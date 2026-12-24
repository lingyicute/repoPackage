import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { WebSocket } from 'ws'
import { once } from 'node:events'
import { record, unpack } from '../room/records.js'
import { startRoom } from '../room/room.js'
import { BinaryWriter } from '../room/protocol/binary/BinaryWriter.js'
import { JoinGamePacket, GameMsgPacket, GameMsgType } from '../room/protocol/packets/index.js'
import { PacketIds } from '../room/protocol/PacketIds.js'
import { rawFrame } from '../room/protocol/snapshot/SnapshotWriter.js'
import { SnapshotReader } from '../room/protocol/snapshot/SnapshotReader.js'
import { encodeNetLevelDataMsg, decodeNetLevelDataMsg } from '../room/protocol/types/NetLevelDataMsg.js'

const TOKEN = Buffer.alloc(32, 0x5a)
const frames = data => {
  const out = []
  for (let offset = 0; offset + 3 <= data.length; offset += 3 + data.readUInt16LE(offset + 1)) {
    out.push({ id: data[offset], body: data.subarray(offset + 3, offset + 3 + data.readUInt16LE(offset + 1)) })
  }
  return out
}
const until = async (fn, ms = 3000) => {
  for (const start = Date.now(); Date.now() - start < ms;) {
    if (fn()) return
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  assert.fail('timeout')
}
const roster = body => {
  const players = []
  let offset = 1
  for (let i = 0; i < body[0]; i += 1) {
    const id = body[offset]
    const uuid = body.subarray(offset + 1, offset + 17)
    const playerTag = body.subarray(offset + 17, offset + 33)
    const levelId = body.readUInt32LE(offset + 33)
    players.push({ id, uuid, playerTag, levelId })
    offset += 37
  }
  return players
}
const suffix = (uuid, text) => uuid.toString('hex').endsWith(text)

async function serve (t, allow = () => true) {
  const room = startRoom({ allow })
  const server = createServer().on('upgrade', room.upgrade)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    room.stop()
    server.close()
  })
  function connect () {
    const ws = new WebSocket(`ws://127.0.0.1:${server.address().port}/room/ws`)
    const opened = once(ws, 'open')
    const peer = { got: [], closed: false, ws }
    ws.on('close', () => { peer.closed = true })
    ws.on('message', (data, binary) => {
      if (!binary) return
      for (const packet of unpack(data, 3)) peer.got.push(...frames(packet))
    })
    peer.write = async body => {
      await opened
      ws.send(body)
    }
    return peer
  }
  return { room, connect }
}
function join (peer, uuid, token = TOKEN) {
  const writer = new BinaryWriter()
  writer.writeUInt32(0xabcd)
  writer.writeUInt8(PacketIds.JoinGame)
  writer.writeUInt8(0)
  JoinGamePacket.encode(writer, { uuid, sessionUuid: uuid, sessionToken: token, levelId: 1 })
  return peer.write(record(writer.toBuffer()))
}
function gameMsg (peer, type, key, payload) {
  const writer = new BinaryWriter()
  writer.writeUInt32(0xabcd)
  writer.writeUInt8(PacketIds.GameMsg)
  writer.writeUInt8(0)
  GameMsgPacket.encode(writer, { type, key, payload })
  return peer.write(record(writer.toBuffer()))
}
const gameMsgs = (peer, type) => peer.got.filter(frame => frame.id === PacketIds.GameMsg && frame.body[0] === type)

test('WS room: connect handshake, roster, election and opaque state relay', async t => {
  const { room, connect } = await serve(t, (id, tok) => (id.endsWith('0a') || id.endsWith('0b')) && tok.equals(TOKEN))
  const a = connect()
  await join(a, '00000000-0000-4000-8000-00000000000a')
  await until(() => a.got.some(frame => frame.id === PacketIds.EnterGame))
  // Responses are ordered: a duplicate Connect would precede EnterGame.
  assert.equal(a.got[0].id, PacketIds.EnterGame)
  const aRoster = roster(a.got[0].body)
  assert.equal(aRoster.length, 1)
  const aId = aRoster[0].id

  // Learn a's envelope key; the queued election keyframe must then arrive.
  await gameMsg(a, GameMsgType.DeltaAck, 0x11, Buffer.from([0, 0]))
  await until(() => gameMsgs(a, GameMsgType.LevelDataElect).length)
  const elect = gameMsgs(a, GameMsgType.LevelDataElect)[0].body
  assert.equal(elect[1], 0x11)
  const electFrame = elect.subarray(3)
  const electData = new SnapshotReader().read(electFrame).data
  assert.equal(electData[0], aId) // the first player is the elected authority

  const b = connect()
  await join(b, '00000000-0000-4000-8000-00000000000b')
  await until(() => b.got.some(frame => frame.id === PacketIds.EnterGame))
  await until(() => a.got.filter(frame => frame.id === PacketIds.EnterGame).length >= 2)
  const bRoster = roster(b.got.find(frame => frame.id === PacketIds.EnterGame).body)
  assert.equal(bRoster.length, 2)
  assert.ok(bRoster.some(player => suffix(player.uuid, '0b')))
  assert.ok(roster(a.got.filter(frame => frame.id === PacketIds.EnterGame).at(-1).body).length === 2)

  await gameMsg(b, GameMsgType.DeltaAck, 0x22, Buffer.from([0, 0]))
  await until(() => gameMsgs(b, GameMsgType.LevelDataElect).length)

  const state = Buffer.from([9, 8, 7, 6])
  // Native uplink snapshots only the avatar; the server supplies id and size.
  await gameMsg(a, GameMsgType.PlayerStateDelta, 0x11, rawFrame(state, 1))
  await until(() => gameMsgs(b, GameMsgType.PlayerStateDelta).length)
  const relayed = gameMsgs(b, GameMsgType.PlayerStateDelta)[0].body
  assert.equal(relayed[1], 0x22) // recipient's key, not the sender's
  assert.equal(relayed[2], 0)
  const relayedFrame = relayed.subarray(3)
  assert.equal(relayedFrame[1], 0) // full raw keyframe
  const relayedState = new SnapshotReader().read(relayedFrame).data
  assert.equal(relayedState[0], aId)
  assert.equal(relayedState.readUInt32LE(1), state.length)
  assert.deepEqual([...relayedState.subarray(5, 5 + state.length)], [...state])

  // The server acknowledges the frame it just consumed (player seq only).
  await until(() => gameMsgs(a, GameMsgType.DeltaAck).length)
  assert.deepEqual([...gameMsgs(a, GameMsgType.DeltaAck)[0].body.subarray(3)], [1, 0])

  // Synthetic record bodies: verify routing, not native event execution.
  // FriendSyncRpc and SocialAcceptOfferRpc hashes, with different peer keys.
  const bId = bRoster.find(player => suffix(player.uuid, '0b')).id
  const sync = Buffer.from([aId, 0xd9, 0x8d, 0x02, 0xf1, 0, 1, 0, aId])
  await gameMsg(a, GameMsgType.NetRpc, 0x11, sync)
  await until(() => gameMsgs(b, 2).length)
  assert.deepEqual([...gameMsgs(b, 2)[0].body], [2, 0x22, aId, ...sync])
  // B accepts A's offer. Both routing bytes must name B; the first event
  // player is A, the second is B. Never rewrite either event field.
  const accept = Buffer.from([bId, 0xdf, 0x65, 0x3e, 0x60, 0, 2, 0, aId, bId])
  await gameMsg(b, GameMsgType.NetRpc, 0x22, accept)
  await until(() => gameMsgs(a, 2).length)
  assert.deepEqual([...gameMsgs(a, 2)[0].body], [2, 0x11, bId, ...accept])
  assert.equal(gameMsgs(b, 2).length, 1, 'no echo to the accepting client')

  // Authority level data is re-framed as a raw keyframe and keeps its bytes.
  const authorityVersion = electData.readUInt16LE(5)
  const levelBytes = encodeNetLevelDataMsg({
    electedPlayer: aId,
    levelId: 1,
    authorityVersion,
    hasInitialData: true,
    levelHash: 0x12345678,
    mergeState: 0,
    levelData: Buffer.from('level-data')
  })
  await gameMsg(a, GameMsgType.LevelDataUpdate, 0x11, rawFrame(levelBytes, 2))
  await until(() => gameMsgs(b, GameMsgType.LevelDataUpdate).length)
  const relayedLevel = gameMsgs(b, GameMsgType.LevelDataUpdate)[0].body
  assert.equal(relayedLevel[1], 0x22)
  const relayedLevelFrame = relayedLevel.subarray(3)
  assert.equal(relayedLevelFrame[1], 0)
  const levelMessage = decodeNetLevelDataMsg(new SnapshotReader().read(relayedLevelFrame).data)
  assert.equal(levelMessage.levelId, 1)
  assert.equal(levelMessage.levelData.toString(), 'level-data')

  // Unknown account and a known id with the wrong token are both dropped.
  const x = connect(); await join(x, '00000000-0000-4000-8000-0000000000ff')
  await until(() => x.closed)
  const y = connect(); await join(y, '00000000-0000-4000-8000-00000000000a', Buffer.alloc(32, 1))
  await until(() => y.closed)
  assert.ok(!a.got.some(frame => frame.id === PacketIds.PlayerLeft))

  room.kick('00000000-0000-4000-8000-00000000000b')
  await until(() => a.got.some(frame => frame.id === PacketIds.PlayerLeft))
})

test('WS room: accepts eight players and refuses the ninth', async t => {
  const { connect } = await serve(t)
  const uuidFor = n => `00000000-0000-4000-8000-0000000000${n.toString(16).padStart(2, '0')}`
  const first = connect()
  for (let count = 1; count <= 8; count += 1) {
    const peer = count === 1 ? first : connect()
    await join(peer, uuidFor(count))
    await until(() => {
      const enter = peer.got.filter(frame => frame.id === PacketIds.EnterGame).at(-1)
      return enter && roster(enter.body).length === count
    })
    if (count > 1) {
      await until(() => {
        const enter = first.got.filter(frame => frame.id === PacketIds.EnterGame).at(-1)
        return enter && roster(enter.body).length === count
      })
    }
  }
  assert.equal(roster(first.got.filter(frame => frame.id === PacketIds.EnterGame).at(-1).body).length, 8)

  const ninth = connect()
  await join(ninth, uuidFor(9))
  await until(() => ninth.closed)
  assert.equal(roster(first.got.filter(frame => frame.id === PacketIds.EnterGame).at(-1).body).length, 8)
})

test('WS room: a Disconnect message removes the player at once', async t => {
  const { connect } = await serve(t)
  const a = connect()
  const b = connect()
  await join(a, '00000000-0000-4000-8000-00000000000a')
  await until(() => a.got.some(frame => frame.id === PacketIds.EnterGame))
  await join(b, '00000000-0000-4000-8000-00000000000b')
  await until(() => b.got.some(frame => frame.id === PacketIds.EnterGame))
  await until(() => a.got.filter(frame => frame.id === PacketIds.EnterGame).length >= 2) // a has seen b arrive
  const writer = new BinaryWriter()
  writer.writeUInt32(0xabcd)
  writer.writeUInt8(PacketIds.Disconnect)
  writer.writeUInt8(0)
  await b.write(record(writer.toBuffer()))
  await until(() => a.got.some(frame => frame.id === PacketIds.PlayerLeft))
})

test('WS room: reject malformed or unauthenticated messages before dispatch', async t => {
  const { room, connect } = await serve(t)
  const uuid = '00000000-0000-4000-8000-00000000000a'
  let hello
  await join({ write: data => { hello = data } }, uuid)
  for (const body of ['text', Buffer.alloc(0), Buffer.of(5, 0), Buffer.of(0x21, 0x21),
    Buffer.alloc(262145), Buffer.concat([hello, hello]), Buffer.concat([hello, Buffer.of(1)]),
    record(Buffer.from([0xcd, 0xab, 0, 0, PacketIds.Disconnect, 0]))]) {
    const peer = connect()
    await peer.write(body)
    await until(() => peer.closed)
    assert.equal(peer.got.length, 0)
    assert.equal(room.levelOf(uuid), undefined)
  }
})

test('WS room: session isolation, eviction and cleanup after close', async t => {
  const { room, connect } = await serve(t)
  const uuid = '00000000-0000-4000-8000-00000000000a'
  const a = connect()
  await join(a, uuid)
  await until(() => a.got.length)
  const b = connect()
  await join(b, uuid)
  await until(() => a.closed && b.got.length)
  assert.deepEqual(roster(a.got[0].body), roster(b.got[0].body))
  assert.equal(room.levelOf(uuid), 1)
  b.ws.close()
  await until(() => room.levelOf(uuid) === undefined)
})

// Fixed run-3 offsets, deliberately independent of JoinGamePacket.encode.
// IPv4 move with no passengers, two bytes of map data, no transfer address.
async function nativeJoin (peer, id, hash, status = 0) {
  const body = Buffer.alloc(217)
  body[15] = id
  body.fill(0x44, 16, 32)
  TOKEN.copy(body, 32)
  body.fill(id, 92, 108)
  body[93] = 0 // bytes after the terminator must not leak into the roster
  body.writeUInt16LE(0x1234, 116)
  body[128] = status
  body.writeUInt32LE(1, 129)
  body.writeUInt32LE(0x00781234, 197)
  body.writeUInt32LE(hash, 201)
  body.writeUInt32LE(2, 205)
  body.set([0xaa, 0xbb], 209)
  await peer.write(record(Buffer.concat([Buffer.from('cdab00000300', 'hex'), body])))
  await until(() => peer.got.length)
  assert.equal(peer.got[0].id, PacketIds.EnterGame)
}

function update (key, level = 1) {
  const frame = Buffer.alloc(6 + 83)
  frame.set([0xcd, 0xab, 0, 0, 4, key, key])
  frame.writeUInt32LE(level, 20)
  return record(frame)
}

const elections = peer => gameMsgs(peer, GameMsgType.LevelDataElect)
const electionBody = peer => elections(peer).at(-1).body.subarray(6) // envelope + raw snapshot header

test('run-3 initial election matches native 32-bit comparison and relays both avatars', async t => {
  const { connect } = await serve(t)
  const hash = 0xfedcba98
  const a = connect(), b = connect()
  await nativeJoin(a, 1, hash)
  await a.write(update(1))
  await until(() => elections(a).length)
  const data = electionBody(a)
  assert.equal(data[7], 1)
  assert.equal(data.readUInt32LE(11), hash, 'mismatch disconnects run-3 with reason 33')
  assert.deepEqual([...data.subarray(8, 11)], [0x34, 0x12, 0x78])
  assert.deepEqual([...data.subarray(22)], [0xaa, 0xbb])
  await nativeJoin(b, 2, hash, 0x80)
  await b.write(update(1))
  await until(() => elections(b).length)
  assert.deepEqual(electionBody(b), data)
  const players = roster(b.got[0].body)
  assert.deepEqual(players.map(p => p.playerTag[0]), [1, 2])
  for (const p of players) assert.deepEqual(p.playerTag.subarray(1), Buffer.alloc(15))
  for (const peer of [a, b]) await gameMsg(peer, 3, 1, Buffer.from('0201ed09080706', 'hex'))
  for (const [peer, other] of [[a, players[1]], [b, players[0]]]) {
    await until(() => gameMsgs(peer, 3).length && gameMsgs(peer, 14).length)
    const state = new SnapshotReader().read(gameMsgs(peer, 3)[0].body.subarray(3)).data
    assert.deepEqual([...state], [other.id, 4, 0, 0, 0, 9, 8, 7, 6])
    assert.equal(gameMsgs(peer, 14)[0].body[3], 2)
  }
})

test('a different local hash cannot trigger reason 33 on late join or re-election', async t => {
  const { connect } = await serve(t)
  const a = connect(), b = connect()
  await nativeJoin(a, 1, 0xdeadbeef)
  await a.write(update(1))
  await until(() => elections(a).length)
  await nativeJoin(b, 2, 0xcafe1234)
  await b.write(update(1))
  await until(() => elections(b).length)
  assert.equal(electionBody(b)[7], 0)
  assert.equal(electionBody(b).length, 22)
  a.ws.close()
  await until(() => elections(b).length === 2)
  assert.equal(electionBody(b)[7], 0)
  assert.equal(electionBody(b)[0], roster(b.got[0].body)[1].id)
})

test('run-3 rekeys, drops stale traffic and never reuses a previous map hash', async t => {
  const { connect } = await serve(t)
  const a = connect(), b = connect()
  await nativeJoin(a, 1, 123)
  await a.write(update(1))
  await until(() => elections(a).length)
  await nativeJoin(b, 2, 123)
  await b.write(update(1))
  await until(() => elections(b).length)
  await b.write(update(2))
  await until(() => elections(b).length === 2)
  assert.equal(elections(b)[1].body[1], 2)
  await gameMsg(b, 3, 1, rawFrame(Buffer.from([42]), 2))
  await b.write(Buffer.concat([update(3, 2), update(4, 1)]))
  await until(() => elections(b).length === 4)
  await until(() => a.got.filter(f => f.id === PacketIds.PlayerChangedLevel).length === 2)
  assert.equal(gameMsgs(a, 3).length, 0)
  assert.equal(elections(b)[3].body[1], 4)
  assert.equal(electionBody(b)[7], 0)
  await gameMsg(a, 3, 1, rawFrame(Buffer.from([43]), 2))
  await until(() => gameMsgs(b, 3).length)
  assert.equal(gameMsgs(b, 3)[0].body[1], 4)
})

test('idle native bridge is woken below the multiplayer activity threshold', async t => {
  const { connect } = await serve(t)
  const a = connect()
  await nativeJoin(a, 1, 0)
  const [wake, binary] = await once(a.ws, 'message', { signal: AbortSignal.timeout(1500) })
  assert.ok(binary)
  assert.equal(wake.length, 0)
  assert.equal(a.got.length, 1) // only EnterGame, not another native event
})

test('latency probe echoes do not postpone the native bridge wake', async t => {
  const { connect } = await serve(t)
  const a = connect()
  await nativeJoin(a, 1, 0)
  // Echoes are text, which the adapter keeps away from the native receive clock.
  const probe = setInterval(() => a.ws.send('p:1'), 200)
  t.after(() => clearInterval(probe))
  await until(() => a.got.length === 1)
  let woken = 0
  a.ws.on('message', (data, binary) => { if (binary && !data.length) woken++ })
  await until(() => woken >= 2, 2500)
})

test('WS room: simultaneous loading recovers both directions even after a snapshot ACK', async t => {
  const { connect } = await serve(t)
  const a = connect(), b = connect()
  await nativeJoin(a, 1, 123)
  await nativeJoin(b, 2, 123)
  await a.write(update(1))
  await b.write(update(2))
  await until(() => elections(a).length && elections(b).length)
  const [alice, bob] = roster(b.got[0].body)
  await gameMsg(a, 3, 1, rawFrame(Buffer.of(42), 2))
  await until(() => gameMsgs(b, 3).length)
  const first = gameMsgs(b, 3)[0].body
  await gameMsg(b, 14, 2, Buffer.of(first[3], 1))
  await gameMsg(b, 3, 2, rawFrame(Buffer.of(43), 2))
  await until(() => gameMsgs(b, 3).length >= 2 && gameMsgs(a, 3).length >= 2)
  for (const [peer, key, other, value] of [[a, 1, bob, 43], [b, 2, alice, 42]]) {
    const states = gameMsgs(peer, 3)
    assert.notEqual(states[0].body[3], states[1].body[3])
    for (const { body } of states) {
      assert.equal(body[1], key)
      assert.equal(body[4], 0)
      const decoded = new SnapshotReader().read(body.subarray(3))
      assert.deepEqual(decoded.data, Buffer.of(other.id, 1, 0, 0, 0, value))
    }
  }
})

test('WS room: extended upstream ACK restores a quiet Avatar after the entire loading window', async t => {
  const { connect } = await serve(t)
  const a = connect(), b = connect()
  await nativeJoin(a, 1, 123); await nativeJoin(b, 2, 123)
  await a.write(update(1)); await b.write(update(2))
  await until(() => elections(a).length && elections(b).length)
  const [alice] = roster(b.got[0].body)
  await gameMsg(a, 3, 1, Buffer.from('0201ed09080706', 'hex'))
  await until(() => gameMsgs(b, 3).length)
  await new Promise(resolve => setTimeout(resolve, 5200))
  const before = gameMsgs(b, 3)
  const seq = before.at(-1).body[3]
  await gameMsg(b, 14, 2, Buffer.of(seq, 1, alice.id))
  await until(() => gameMsgs(b, 3).length > before.length)
  const body = gameMsgs(b, 3).at(-1).body
  assert.deepEqual([...body.subarray(0, 3)], [3, 2, 0])
  assert.notEqual(body[3], seq)
  assert.deepEqual(new SnapshotReader().read(body.subarray(3)).data, Buffer.of(alice.id, 4, 0, 0, 0, 9, 8, 7, 6))
})

test('WS room: text latency probe echoes after join and rejects invalid text', async t => {
  const { connect } = await serve(t)
  const peer = connect()
  await join(peer, '00000000-0000-4000-8000-00000000000c')
  await until(() => peer.got.some(frame => frame.id === PacketIds.EnterGame))
  const replies = []
  peer.ws.on('message', (data, binary) => {
    if (!binary) replies.push(data.toString('utf8'))
  })
  peer.ws.send('p:42')
  await until(() => replies.includes('p:42'))
  peer.ws.send('bad')
  await until(() => peer.closed)
})
