import test from 'node:test'
import assert from 'node:assert/strict'
import { BinaryWriter } from '../room/protocol/binary/BinaryWriter.js'
import { BinaryReader } from '../room/protocol/binary/BinaryReader.js'
import { GameMsgPacket, GameMsgType } from '../room/protocol/packets/index.js'
import { PacketCodec } from '../room/protocol/PacketCodec.js'
import { PacketIds } from '../room/protocol/PacketIds.js'
import { SnapshotWriter, rawFrame } from '../room/protocol/snapshot/SnapshotWriter.js'
import { SnapshotReader } from '../room/protocol/snapshot/SnapshotReader.js'
import { decodeNetLevelDataMsg } from '../room/protocol/types/NetLevelDataMsg.js'
import { fnv1a8 } from '../room/protocol/snapshot/fnv1a.js'
import { GameMessageService } from '../room/features/gamemsg/GameMessageService.js'
import { LevelService } from '../room/features/level/LevelService.js'
import { LevelStateStore } from '../room/domain/LevelStateStore.js'
import { PlayerStore } from '../room/domain/PlayerStore.js'

test('Connect is a local adapter event, not a server frame', () => {
  const codec = new PacketCodec()
  assert.throws(() => codec.encodeServer({ id: PacketIds.Connect }), /unknown server packet/)
})

test('snapshot frames use FNV-1a low byte and raw keyframes', () => {
  assert.equal(fnv1a8(Buffer.alloc(0)), 0xc5)
  const writer = new SnapshotWriter()
  const frame = writer.write(Buffer.from('hello'))
  assert.equal(frame[1], 0)
  assert.notEqual(frame[0], 0)
  assert.equal(frame[2], fnv1a8(Buffer.from('hello')))
  const reader = new SnapshotReader()
  const result = reader.read(frame)
  assert.equal(result.ok, true)
  assert.equal(result.data.toString(), 'hello')
  const corrupt = Buffer.from([1, 0, fnv1a8(Buffer.from('x')) ^ 1, 0x78])
  assert.equal(reader.read(corrupt).reason, 'checksum')
})

test('non-RPC GameMsg envelope keeps byte two zero', () => {
  const writer = new BinaryWriter()
  GameMsgPacket.encode(writer, { type: 3, key: 0x42, senderId: 7, payload: Buffer.from([1, 2]) })
  assert.deepEqual([...writer.toBuffer()], [3, 0x42, 0, 1, 2])
  const decoded = GameMsgPacket.decode(new BinaryReader(Buffer.from([3, 0x42, 0, 1, 2])))
  assert.equal(decoded.key, 0x42)
  assert.deepEqual([...decoded.payload], [1, 2])
})

function room (now) {
  const players = new PlayerStore(), levels = new LevelStateStore({})
  const sent = []
  const broadcaster = {
    broadcast () {},
    send (session, packet) {
      if (session.down) throw new Error('offline')
      sent.push({ session, packet })
    }
  }
  const game = new GameMessageService({ players, levels, broadcaster, now })
  const maps = new LevelService({ players, levels, broadcaster, gameMessages: game })
  const add = id => players.add({ session: { id }, uuid: String(id), levelId: 1 })
  return { add, maps, game, sent, levels }
}

test('a queued election survives heavy traffic but never a change of level', () => {
  const { add, maps, game, levels, sent } = room()
  const a = add(1)
  game.seedLevel(a, { levelData: Buffer.from('old') })
  maps.ensureAuthority(1, a)
  const sender = add(2)
  for (let i = 0; i < 100; i++) game.relay(sender, GameMsgType.NetRpc, Buffer.alloc(8, i))
  game.players.removeBySession(sender.session)
  assert.equal(a.outbox.length, 64)
  assert.equal(a.outbox[0].type, GameMsgType.LevelDataElect)
  maps.changeLevel(a.session, { levelId: 2, levelChangeCount: 1 })
  assert.equal(a.outbox.length, 0)
  assert.equal(sent.length, 1)
  const elect = sent[0].packet.payload
  assert.equal(elect.key, 1)
  assert.equal(elect.type, GameMsgType.LevelDataElect)
  assert.equal(decodeNetLevelDataMsg(new SnapshotReader().read(elect.payload).data).levelId, 2)
  assert.equal(game.levelBytes.has(1), false)
  assert.equal(levels.getAuthority(1), undefined)
  assert.equal(levels.getAuthority(2), a)
})

test('late joiners cannot seed an occupied level; send failures are isolated', () => {
  const { add, maps, game, sent } = room()
  const a = add(1), b = add(2), c = add(3)
  maps.ensureAuthority(1, a)
  game.seedLevel(b, { levelData: Buffer.from('other') })
  assert.equal(game.levelBytes.has(1), false)
  b.session.down = true
  b.gameKey = c.gameKey = 1
  game.relay(a, GameMsgType.NetRpc, Buffer.alloc(8))
  assert.equal(sent.length, 1)
  assert.equal(sent[0].session, c.session)
  assert.equal(sent[0].packet.id, PacketIds.GameMsg)
  b.lastLevelSeq = 9
  game.tick()
  assert.equal(b.ackedLevelSeq, 0)
  b.session.down = false
  game.tick()
  assert.equal(b.ackedLevelSeq, 9)
})

test('run-3 snapshot writer starts from the implicit empty base 1', () => {
  const reader = new SnapshotReader()
  const native = Buffer.from('0201ed09080706', 'hex')
  assert.deepEqual(reader.read(native), { ok: true, seq: 2, data: Buffer.from([9, 8, 7, 6]) })
  for (let seq = 3; seq <= 17; seq++) reader.read(Buffer.from([seq, 0, 0xc5]))
  assert.equal(reader.read(native).reason, 'missing_base')
})

test('first LevelUpdate can release queued messages before a GameMsg', () => {
  const { add, maps, game, sent } = room()
  const a = add(1)
  maps.ensureAuthority(1, a)
  maps.changeLevel(a.session, { levelId: 1, levelChangeCount: 1 })
  assert.equal(sent[0].packet.payload.key, 1)
  maps.changeLevel(a.session, { levelId: 2, levelChangeCount: 2 })
  assert.equal(sent[1].packet.payload.key, 2)
  maps.changeLevel(a.session, { levelId: 1, levelChangeCount: 1 })
  assert.equal(a.gameKey, 2)
  assert.equal(a.levelId, 2)
})

test('queued RPCs use current sessions, not client claims or recycled netIds', () => {
  const { add, maps, game, sent } = room()
  const a = add(1), b = add(2), c = add(3), d = add(4)
  const payload = Buffer.from([99, 1, 2, 3, 4, 0, 2, 0, 8, 9])
  for (const player of [a, c, d]) {
    game.handle(player.session, { type: 2, key: 1, senderId: 99, payload })
  }
  assert.equal(payload[0], 99)
  game.players.removeBySession(c.session)
  game.players.add({ session: { id: 5 }, id: c.id, uuid: '3', levelId: 1 })
  maps.changeLevel(d.session, { levelChangeCount: 2, levelId: 1 })
  game.handle(a.session, { type: 2, key: 1, payload: payload.subarray(0, 7) })
  maps.changeLevel(b.session, { levelChangeCount: 7, levelId: 1 })
  const rpcs = sent.filter(x => x.session === b.session && x.packet.payload.type === 2)
  assert.equal(rpcs.length, 1)
  const msg = rpcs[0].packet.payload
  assert.equal(msg.key, 7)
  assert.equal(msg.senderId, a.id)
  assert.deepEqual([...msg.payload], [a.id, ...payload.subarray(1)])
})

test('late key gets only current avatars, isolated per frame, then one loading recovery', () => {
  const { add, game, maps, sent } = room()
  const a = add(1), b = add(2), c = add(3), d = add(4)
  const state = (p, n) => game.handle(p.session, { type: 3, key: 1, payload: rawFrame(Buffer.from([n]), n) })
  const received = () => sent.filter(x => x.session === b.session && x.packet.payload.type === 3)
    .map(x => [...new SnapshotReader().read(x.packet.payload.payload).data])
  maps.ensureAuthority(1, a)
  state(c, 2)
  state(d, 3)
  for (let n = 1; n <= 80; n++) state(a, n)
  maps.changeLevel(c.session, { levelChangeCount: 2, levelId: 2 })
  assert.equal(b.outbox.some(msg => msg.type === 3), false)
  maps.changeLevel(b.session, { levelChangeCount: 1, levelId: 1 })
  const expected = [[a.id, 1, 0, 0, 0, 80], [d.id, 1, 0, 0, 0, 3]]
  assert.deepEqual(received(), expected)
  state(b, 2)
  state(b, 3)
  assert.deepEqual(received(), [...expected, ...expected])
})

test('first key on another map elects before bootstrap; rekey keeps XOR base, not cached state', () => {
  const { add, game, maps, sent } = room()
  const a = add(1), b = add(2)
  maps.changeLevel(a.session, { levelChangeCount: 1, levelId: 2 })
  game.handle(a.session, { type: 3, key: 1, payload: rawFrame(Buffer.from([42]), 2) })
  maps.changeLevel(b.session, { levelChangeCount: 1, levelId: 2 })
  assert.deepEqual(sent.filter(x => x.session === b.session).map(x => x.packet.payload.type), [8, 3])
  maps.changeLevel(a.session, { levelChangeCount: 2, levelId: 2 })
  assert.equal(a.state, null)
  const diff = Buffer.from([1])
  game.handle(a.session, { type: 3, key: 2, payload: Buffer.from([0, 2, fnv1a8(diff), ...diff]) })
  assert.deepEqual(a.state, Buffer.from([43]))
  assert.equal(sent.at(-1).session, b.session)
})

function loadingRoom () {
  let now = 0
  const r = room(() => now)
  const enter = (p, key = 1, levelId = 1) => r.maps.changeLevel(p.session, { levelChangeCount: key, levelId })
  const state = (p, n) => r.game.handle(p.session, { type: 3, key: p.gameKey, payload: rawFrame(Buffer.of(n), n) })
  const advance = ms => { now += ms; r.game.tick() }
  const received = p => r.sent.filter(x => x.session === p.session && x.packet.payload.type === 3)
    .map(({ packet: { payload: { key, payload } } }) => {
      const { data } = new SnapshotReader().read(payload)
      assert.equal(data.readUInt32LE(1), 1)
      return [key, data[0], data[5]]
    })
  return { ...r, enter, state, advance, received }
}

test('live states after both keys but before first local state are recovered, newest only', () => {
  const { add, enter, state, received, game } = loadingRoom()
  const a = add(1), b = add(2), c = add(3)
  for (const p of [a, b, c]) enter(p)
  state(a, 2); state(a, 3); state(c, 4)
  game.handle(b.session, { type: 14, key: 1, payload: Buffer.of(3, 1) })
  game.handle(b.session, { type: 3, key: 1, payload: Buffer.of(1) })
  assert.equal(received(b).length, 3)
  state(b, 5); state(b, 6)
  assert.deepEqual(received(b).slice(3), [[1, a.id, 3], [1, c.id, 4]])
})

test('established viewer gets bounded, spaced recovery for a quiet newcomer, not busy peers or RPCs', () => {
  const { add, enter, state, advance, received, game, sent } = loadingRoom()
  const a = add(1), b = add(2), c = add(3)
  enter(a); state(a, 2); enter(b); enter(c)
  state(b, 3)
  game.relay(b, 2, Buffer.alloc(8))
  for (let n = 4; n < 104; n++) { state(c, n); advance(100) }
  const quiet = () => received(a).filter(x => x[1] === b.id)
  assert.deepEqual(quiet(), Array(4).fill([1, b.id, 3]))
  assert.equal(received(a).length, 104)
  assert.equal(sent.filter(x => x.session === a.session && x.packet.payload.type === 2).length, 1)
  state(b, 5)
  advance(10000)
  assert.equal(quiet().length, 5, 'ordinary updates must not rearm recovery')
})

test('loading recovery never crosses level, key, departure or recycled netId boundaries', () => {
  const { add, enter, state, advance, received, game, maps, sent } = loadingRoom()
  const a = add(1), b = add(2), c = add(3), d = add(4)
  for (const p of [a, b, c, d]) enter(p)
  state(a, 1); state(b, 2); state(c, 3); state(d, 4)
  enter(a, 2); enter(b, 2, 2); enter(c, 2)
  maps.release(game.players.removeBySession(d.session))
  const e = game.players.add({ session: { id: 5 }, id: d.id, uuid: '5', levelId: 1 })
  enter(e); sent.length = 0
  advance(500)
  assert.deepEqual(received(a), [])
  state(e, 7); state(c, 8); state(a, 9)
  sent.length = 0
  advance(500)
  assert.deepEqual(received(a).sort(), [[2, c.id, 8], [2, e.id, 7]])
  assert.deepEqual(received(b), [])
  assert.deepEqual(received(d), [])
})

test('recovery reads the latest state at send time and expires after a stalled tick', () => {
  const { add, enter, state, advance, received } = loadingRoom()
  const a = add(1), b = add(2)
  enter(a); enter(b); state(a, 2); state(b, 3)
  advance(100); state(b, 4); advance(100)
  assert.equal(received(a).length, 2)
  advance(300)
  assert.deepEqual(received(a), [[1, b.id, 3], [1, b.id, 4], [1, b.id, 4]])
  advance(6000)
  assert.equal(received(a).length, 3)
  assert.equal(a.avatarRecovery.size, 0)
})

test('late Avatar reset after recovery expiry pulls only requested current peers', () => {
  const { add, enter, state, advance, received, game, sent } = loadingRoom()
  const a = add(1), b = add(2), c = add(3), d = add(4)
  for (const p of [a, b, c, d]) { enter(p); state(p, p.id + 1) }
  state(b, 42); advance(6000); sent.length = 0
  const ack = (key, ...ids) => game.handle(a.session, { type: 14, key, payload: Buffer.of(1, 1, ...ids) })
  ack(1); ack(2, b.id); ack(1, ...Array(8).fill(b.id))
  advance(100)
  assert.deepEqual(received(a), [])
  for (let i = 0; i < 50; i++) ack(1, a.id, b.id, b.id, 0, 255, c.id)
  advance(100)
  assert.deepEqual(received(a), [[1, b.id, 42], [1, c.id, 4]])
  assert.deepEqual(received(b), [])
  assert.deepEqual(received(d), [])
  ack(1, b.id); state(b, 43); advance(100)
  assert.deepEqual(received(a).slice(2), [[1, b.id, 43]], 'a live frame satisfies an outstanding pull')
})

test('pending Avatar pulls never follow a rekey, level change or reused netId', () => {
  const { add, enter, state, advance, received, game, maps, sent } = loadingRoom()
  const a = add(1), b = add(2), c = add(3), d = add(4)
  for (const p of [a, b, c, d]) { enter(p); state(p, p.id + 1) }
  advance(6000)
  const pull = (...ids) => game.handle(a.session, { type: 14, key: 1, payload: Buffer.of(1, 1, ...ids) })
  pull(b.id, c.id, d.id)
  enter(b, 2); state(b, 10); enter(c, 2, 2); state(c, 11)
  maps.release(game.players.removeBySession(d.session))
  const e = game.players.add({ session: { id: 5 }, id: d.id, uuid: '5', levelId: 1 })
  enter(e); state(e, 12); sent.length = 0
  pull(c.id); advance(100)
  assert.deepEqual(received(a), [])
  pull(b.id, e.id); enter(a, 2); sent.length = 0; advance(100)
  assert.deepEqual(received(a), [])
})

test('friend move delivers only fresh target states to the requester, including a quiet friend', () => {
  const { add, enter, state, received, advance, game, sent } = loadingRoom()
  const a = add(1), b = add(2), c = add(3)
  enter(b, 22, 2); enter(c, 33, 3)
  state(b, 2); state(c, 3)
  let allowed = true
  const join = id => game.friendMove('1', id, () => allowed)
  assert.equal(join('1'), null)
  assert.equal(join('4'), null)
  assert.equal(join('2').level, 2)
  advance(250) // no recipient key yet
  assert.deepEqual(received(a), [])
  enter(a, 11)
  advance(100)
  assert.deepEqual(received(a), [[11, b.id, 2]])
  state(b, 4)
  advance(800)
  assert.deepEqual(received(a), [[11, b.id, 2], [11, b.id, 4]])
  assert.deepEqual(received(b), []); assert.deepEqual(received(c), [])
  sent.length = 0
  join('3') // replaces, not adds to, the previous handoff
  advance(900)
  assert.deepEqual(received(a), [[11, c.id, 3]])
  allowed = false
  advance(100); allowed = true; advance(900)
  assert.equal(received(a).length, 1)
  join('2'); advance(10000)
  assert.equal(received(a).length, 1)
})

test('friend move ends on either rekey, map change or leave; same-map idle targets also wake', () => {
  const { add, enter, state, received, advance, game, maps, sent } = loadingRoom()
  const a = add(1), b = add(2)
  enter(a); enter(b, 1, 2)
  const join = () => game.friendMove('1', '2', () => true)
  join(); advance(500)
  state(b, 2); advance(100)
  assert.deepEqual(received(a), [[1, b.id, 2]])
  enter(b, 2, 3); state(b, 3); advance(900)
  join(); enter(a, 2); advance(900)
  join(); enter(b, 3, 3); state(b, 4); advance(900)
  assert.equal(received(a).length, 1)
  join(); enter(a, 3, 3) // ordinary same-level bootstrap takes over
  assert.deepEqual(received(a).at(-1), [3, b.id, 4])
  advance(6000); sent.length = 0
  join(); advance(300)
  assert.deepEqual(received(a), [[3, b.id, 4]])
  maps.release(b)
  assert.equal(game.friendJoins.size, 0)
})

test('a delta longer than its base keeps the tail at the same offset', () => {
  const reader = new SnapshotReader()
  const frame = (seq, base, payload) => Buffer.from([seq, base, fnv1a8(payload), ...payload])
  assert.ok(reader.read(frame(2, 0, Buffer.of(1, 2, 3))).ok)
  // XOR against 1,2,3 with a zero run over the shared bytes, followed by two new bytes.
  assert.deepEqual(reader.read(frame(3, 2, Buffer.of(0, 3, 4, 5))).data, Buffer.of(1, 2, 3, 4, 5))
})

test('a rejoin does not rewind netId allocation onto recently freed IDs', () => {
  const players = new PlayerStore()
  const add = (n, id) => players.add({ session: { id: n }, uuid: `u${n}`, id })
  add(1); add(2); add(3)
  players.removeBySession({ id: 2 })
  players.removeBySession({ id: 1 })
  assert.equal(add(4, 1).id, 1)
  assert.equal(add(5).id, 4)
})

test('a key counter that wraps to 0 still rejects late messages and accepts avatar pulls', () => {
  const { add, enter, state, game, maps } = loadingRoom()
  const a = add(1), b = add(2)
  enter(b, 1)
  state(b, 7)
  for (const key of [100, 200, 255, 256]) maps.changeLevel(a.session, { levelChangeCount: key & 0xff, levelId: 1 })
  assert.equal(a.gameKey, 0)
  game.handle(a.session, { type: 3, key: 255, payload: rawFrame(Buffer.of(1), 2) })
  assert.equal(a.gameKey, 0)
  assert.equal(a.state, null)
  enter(b, 2)
  state(b, 8)
  a.avatarRecovery.clear()
  game.handle(a.session, { type: 14, key: 0, payload: Buffer.of(0, 0, b.id) })
  assert.equal(a.avatarRecovery.get(b)?.pull, true)
})
