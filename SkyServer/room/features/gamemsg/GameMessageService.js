import { PacketIds } from '../../protocol/PacketIds.js'
import { GameMsgType } from '../../protocol/packets/shared/GameMsgPacket.js'
import { SnapshotReader } from '../../protocol/snapshot/SnapshotReader.js'
import { rawFrame } from '../../protocol/snapshot/SnapshotWriter.js'
import { fnv1a8 } from '../../protocol/snapshot/fnv1a.js'
import { decodeNetLevelDataMsg, encodeNetLevelDataMsg } from '../../protocol/types/NetLevelDataMsg.js'
import { PLAYER_STATE_MAX_BYTES } from '../../protocol/snapshot/constants.js'

const OUTBOX_LIMIT = 64
// A DeltaAck confirms decoding, not application to an Avatar. Give a quiet
// peer a few more opportunities across native update passes, never forever.
const RECOVERY_DELAYS_MS = [400, 1000, 2200]
const RECOVERY_LIMIT_MS = 5000
const LIVE_STATE_MS = 300

// Preserve the event records. NetRpc has a separate sender prefix too.
const RELAY_TYPES = new Set([
  GameMsgType.NetRpc,
  GameMsgType.Critters,
  GameMsgType.MusicSync
])

function packPlayerState (source) {
  const payload = Buffer.allocUnsafe(5 + source.state.length)
  payload[0] = source.id
  payload.writeUInt32LE(source.state.length, 1)
  source.state.copy(payload, 5)
  return payload
}

// GameMsg relay and snapshot handling.
// Incoming type 3 / 11 frames are decoded with a per-sender reader, cached as opaque bytes
// and re-sent to every other player as a fresh keyframe (base 0, new sequence), so no
// recipient shares sequence or window state with the sender. Type 8 is the election keyframe.
export class GameMessageService {
  constructor ({ players, levels, broadcaster, logger, now = () => performance.now() }) {
    this.now = now
    this.friendJoins = new Map() // viewer Player -> one authorized destination
    this.players = players
    this.levels = levels
    this.broadcaster = broadcaster
    this.logger = logger
    this.levelBytes = new Map() // levelId -> NetLevelData bytes
  }

  setGameKey (player, key, { deferSync = false } = {}) {
    if (!deferSync && player.gameKey === key) return
    if (deferSync || player.gameKey !== null) this.cancelFriendJoins(player)
    player.gameKey = key
    // LevelUpdate changes routing, not the transport's XOR bases. Never
    // expose the previous epoch's cached avatar to a new arrival.
    this.clearAvatar(player)
    const queued = player.outbox.splice(0)
    if (deferSync) return // LevelService must elect before syncing a new map or epoch
    for (const message of queued) {
      if (!message.origin) this.send(player, message.type, message.payload)
    }
    this.syncStatesTo(player)
    for (const { type, payload, origin } of queued) {
      if (!origin) continue
      const source = this.players.getBySession(origin)
      // A reconnect can reuse a netId, but not the room session ID.
      if (!source || source.levelId !== player.levelId || source.gameKey !== origin.key) continue
      this.send(player, type, payload, source)
    }
  }

  handle (session, packet) {
    const source = this.players.getBySession(session)
    if (!source) return
    // Once LevelUpdate establishes the epoch, a delayed GameMsg must not
    // roll it back or release state under the wrong recipient key.
    if (source.levelUpdated && packet.key !== source.lvSeq) return
    this.setGameKey(source, packet.key)

    switch (packet.type) {
      case GameMsgType.PlayerStateDelta:
        this.receivePlayerState(source, packet.payload)
        return
      case GameMsgType.LevelDataUpdate:
        this.receiveLevelData(source, packet.payload)
        return
      case GameMsgType.LevelDataElect:
        this.receiveElect(source, packet.payload)
        return
      case GameMsgType.DeltaAck:
        this.requestAvatars(source, packet.payload)
        return
      default:
        if (RELAY_TYPES.has(packet.type)) this.relay(source, packet.type, packet.payload)
    }
  }

  send (target, type, payload, source) {
    if (!target?.session || (type === GameMsgType.NetRpc && !source)) return false
    if (target.gameKey === null) {
      if (type === GameMsgType.LevelDataElect) {
        target.outbox = target.outbox.filter(msg => msg.type !== type)
      }
      if (target.outbox.length >= OUTBOX_LIMIT) {
        const index = target.outbox.findIndex(msg => msg.type !== GameMsgType.LevelDataElect)
        target.outbox.splice(index, 1)
      }
      const origin = source && { id: source.session.id, key: source.gameKey }
      target.outbox.push({ type, payload, origin })
      return false
    }
    try {
      this.broadcaster.send(target.session, {
        id: PacketIds.GameMsg,
        payload: { type, key: target.gameKey, senderId: type === GameMsgType.NetRpc ? source.id : 0, payload }
      })
      return true
    } catch (err) {
      this.logger?.warn?.({ err }, 'game message send failed')
      return false
    }
  }

  relay (source, type, payload) {
    if (type === GameMsgType.NetRpc) {
      // 0x1ae9e04 writes one netId BEFORE the records. 0x1ae6f64 reads it,
      // but 0x1ae2928 independently checks the envelope against the actor.
      // Derive both from the session, never rewrite IDs inside event data.
      if (payload.length < 8) return // sender + u32 class + u8 flags + 13 bits
      payload = Buffer.from(payload)
      payload[0] = source.id
    }
    for (const target of this.players.listInLevel(source.levelId)) {
      if (target === source) continue
      this.send(target, type, payload, source)
    }
  }

  receivePlayerState (source, frame) {
    const result = source.playerReader.read(frame)
    // 0x1ae7d30..0x1ae7d70 snapshots just the local PlayerState. Only
    // downstream snapshots contain the netId and length (0x1ae6be0).
    if (!result.ok || !result.data.length || result.data.length > PLAYER_STATE_MAX_BYTES) return
    if (result.seq) source.lastPlayerSeq = result.seq
    source.receivedStates++
    const first = source.state === null
    source.state = result.data
    const payload = packPlayerState(source)
    const checksum = fnv1a8(payload)
    for (const target of this.players.listInLevel(source.levelId)) {
      if (target !== source) this.sendState(target, source, first, payload, checksum)
    }
    // Both clients may have keys before either has state. Re-read membership
    // on the first valid local snapshot even if the key-time sync was empty.
    if (first) this.syncStatesTo(source)
  }

  requestAvatars (target, ack) {
    // Bytes 0..1 are snapshot sequences, NOT Avatar confirmations. Only the
    // WSS adapter appends netIds after a remote Avatar has been reset.
    if (!target.levelUpdated || ack.length <= 2 || ack.length > 2 + 7) return
    const requested = ack.subarray(2)
    const now = this.now()
    for (const source of this.players.listInLevel(target.levelId)) {
      if (source === target || !source.state || !requested.includes(source.id)) continue
      // One pull per pair per tick. Reuse the same cleanup on either end's
      // rekey/disconnect. A live update sent AFTER the request also satisfies it.
      if (target.avatarRecovery.get(source)?.pull) continue
      target.avatarRecovery.set(source, {
        pull: true, due: now, expires: now + RECOVERY_LIMIT_MS,
        attempt: 0, lastSent: -Infinity
      })
    }
  }

  sendState (target, source, startRecovery = false, preparedPayload = null, checksum) {
    // Never queue serialized states: both membership and state can change
    // before the first key. One missing avatar aborts the native record loop
    // (0x1ae6c84 / 0x1ae71d4), so isolate each peer in its own keyframe.
    if (target.gameKey === null || !source.state) return
    const payload = preparedPayload ?? packPlayerState(source)
    const frame = target.playerWriter.write(payload, checksum)
    if (startRecovery) {
      const now = this.now()
      target.avatarRecovery.set(source, {
        due: now + RECOVERY_DELAYS_MS[0], expires: now + RECOVERY_LIMIT_MS,
        attempt: 0, lastSent: -Infinity
      })
    }
    if (frame && this.send(target, GameMsgType.PlayerStateDelta, frame)) {
      const pending = target.avatarRecovery.get(source)
      if (pending) pending.lastSent = this.now()
    }
  }

  syncStatesTo (target) {
    if (target.gameKey === null) return
    for (const source of this.players.listInLevel(target.levelId)) {
      if (source === target || !source.state) continue
      this.sendState(target, source, true)
    }
  }

  receiveLevelData (source, frame) {
    const result = source.levelReader.read(frame)
    if (!result.ok) return
    if (result.seq) source.lastLevelSeq = result.seq

    let message
    try {
      message = decodeNetLevelDataMsg(result.data)
    } catch {
      return
    }
    if (message.levelId !== source.levelId) return

    const authority = this.levels.getAuthority(source.levelId)
    if (authority && authority !== source) {
      this.logger?.debug?.({ playerId: source.id, levelId: source.levelId }, 'ignored level data from non-authority')
      return
    }
    source.levelHash = message.levelHash
    if (!authority) {
      this.levels.setAuthority(source.levelId, source, { reason: 'level_data_first' })
    }
    const bytes = Buffer.from(result.data)
    bytes[0] = source.id
    bytes.writeUInt16LE(this.levels.getAuthorityVersion(source.levelId), 5)
    this.saveLevelData(source.levelId, bytes)
    if (!authority) this.pushElect(source.levelId)
    this.broadcastLevelData(source)
  }

  // Type 8 is the server's own election message. A client's type 8 is adopted only
  // when the level has no authority yet; otherwise it is ignored.
  receiveElect (source, frame) {
    let result
    try {
      result = new SnapshotReader().read(frame)
    } catch {
      return
    }
    if (!result.ok) return
    try {
      const message = decodeNetLevelDataMsg(result.data)
      if (message.levelId !== source.levelId) return
      const authority = this.levels.getAuthority(source.levelId)
      if (authority && authority !== source) return
      source.levelHash = message.levelHash
      if (!authority) {
        this.levels.setAuthority(source.levelId, source, { reason: 'client_elect' })
      }
      const bytes = Buffer.from(result.data)
      bytes[0] = source.id
      bytes.writeUInt16LE(this.levels.getAuthorityVersion(source.levelId), 5)
      this.saveLevelData(source.levelId, bytes)
      if (!authority) this.pushElect(source.levelId)
    } catch {}
  }

  saveLevelData (levelId, bytes) {
    if (!this.levelBytes.has(levelId) && this.levelBytes.size >= 64) {
      this.levelBytes.delete(this.levelBytes.keys().next().value)
    }
    this.levelBytes.set(levelId, Buffer.from(bytes))
  }

  broadcastLevelData (source) {
    const bytes = this.levelBytes.get(source.levelId)
    if (!bytes) return
    const checksum = fnv1a8(bytes)
    for (const target of this.players.listInLevel(source.levelId)) {
      if (target === source) continue
      const frame = target.levelWriter.write(bytes, checksum)
      if (frame) this.send(target, GameMsgType.LevelDataUpdate, frame)
    }
  }

  seedLevel (player, join) {
    const existing = this.levelBytes.get(player.levelId)
    if (existing?.[7] & 1) return
    const data = Buffer.from(join.levelData ?? [])
    if (!data.length) return
    const authority = this.levels.getAuthority(player.levelId) ?? player
    if (authority !== player) return
    const bytes = encodeNetLevelDataMsg({
      electedPlayer: authority.id,
      levelId: player.levelId,
      authorityVersion: this.levels.getAuthorityVersion(player.levelId),
      hasInitialData: true,
      // JoinGame copies NetLevelData+0..2 and +4..7, not NetVersion.
      unknown2: join.levelMeta & 0xffff,
      unknown3: (join.levelMeta >>> 16) & 0xff,
      levelHash: join.levelHash,
      mergeState: join.mergeState ?? 0,
      levelData: data
    })
    this.saveLevelData(player.levelId, bytes)
  }

  electBytes (levelId) {
    const authority = this.levels.getAuthority(levelId)
    if (!authority) return null
    const version = this.levels.getAuthorityVersion(levelId)
    const cached = this.levelBytes.get(levelId)
    if (cached) {
      const bytes = Buffer.from(cached)
      bytes[0] = authority.id ?? 0
      bytes.writeUInt16LE(version, 5)
      return bytes
    }
    return encodeNetLevelDataMsg({
      electedPlayer: authority.id,
      levelId,
      authorityVersion: version,
      hasInitialData: false,
      levelData: Buffer.alloc(0)
    })
  }

  pushElect (levelId, target = null) {
    const bytes = this.electBytes(levelId)
    if (!bytes) return
    if (bytes[7] & 1) this.saveLevelData(levelId, bytes)
    const frame = rawFrame(bytes, 1)
    const initial = decodeNetLevelDataMsg(bytes)
    let electionOnly
    const targets = target ? [target] : this.players.listInLevel(levelId)
    for (const player of targets) {
      // 0x1ae6e78..80: a mismatched initial hash disconnects BOTH native
      // transports (reason 33). LevelUpdate alone does not tell us the hash.
      // Elect normally without installing unverified bytes on that recipient.
      if (initial.hasInitialData && player.levelHash !== initial.levelHash) {
        electionOnly ??= rawFrame(encodeNetLevelDataMsg({
          levelId, electedPlayer: initial.electedPlayer, authorityVersion: initial.authorityVersion
        }))
        this.send(player, GameMsgType.LevelDataElect, electionOnly)
      } else {
        this.send(player, GameMsgType.LevelDataElect, frame)
      }
    }
  }

  clearAvatar (player) {
    player.state = null
    player.avatarRecovery.clear()
    for (const target of this.players.list()) target.avatarRecovery.delete(player)
  }

  // Same address: run-3 waits for a *new* target PlayerState before it
  // changes levels (0x1ae6d4c -> 0x17e5d24). A roster alone cannot do it.
  friendMove (viewerId, friendId, allowed) {
    const viewer = this.players.getByUuid(viewerId)
    const source = this.players.getByUuid(friendId)
    if (!viewer || !source || viewer === source || !source.levelId || !allowed()) return null
    const now = this.now()
    this.friendJoins.set(viewer, { source, allowed, due: now + 200, expires: now + 9000 })
    return { target_id: source.uuid.toString(), level: source.levelId,
      level_hash: source.levelHash ?? 0, client_version: source.clientVersion }
  }

  cancelFriendJoins (player) {
    this.friendJoins.delete(player)
    for (const [viewer, pending] of this.friendJoins) {
      if (pending.source === player) this.friendJoins.delete(viewer)
    }
  }

  resumeFriendJoins (now) {
    for (const [viewer, pending] of this.friendJoins) {
      const { source, allowed, due, expires } = pending
      if (now >= expires || !allowed()) {
        this.friendJoins.delete(viewer)
        continue
      }
      // HTTP and WSS arrive independently. Retry even for a stationary
      // friend, using the receiver's snapshot sequence and current key.
      if (now < due || viewer.gameKey === null || !source.state) continue
      this.sendState(viewer, source)
      pending.due = now + 750
    }
  }

  onLeave (player) {
    this.cancelFriendJoins(player)
    this.clearAvatar(player)
  }

  recoverAvatars (target, now) {
    for (const [source, pending] of target.avatarRecovery) {
      if (now >= pending.expires || this.players.getBySession(source.session) !== source ||
          source.levelId !== target.levelId || !source.state) {
        target.avatarRecovery.delete(source)
        continue
      }
      if (now < pending.due) continue
      // A live update counts as this opportunity. Never replay an RPC or
      // catch up a backlog of timers after an event-loop stall.
      if (now - pending.lastSent >= LIVE_STATE_MS) this.sendState(target, source)
      // A pull is an immediate bootstrap, before the normal timed retries.
      if (pending.pull) pending.pull = false
      else pending.attempt++
      const delay = RECOVERY_DELAYS_MS[pending.attempt]
      if (delay === undefined) target.avatarRecovery.delete(source)
      else pending.due = now + delay
    }
  }

  tick () {
    const now = this.now()
    this.resumeFriendJoins(now)
    for (const player of this.players.list()) {
      if (player.gameKey === null) continue
      this.recoverAvatars(player, now)
      if (player.lastPlayerSeq === player.ackedPlayerSeq && player.lastLevelSeq === player.ackedLevelSeq) continue
      const ack = Buffer.from([player.lastPlayerSeq, player.lastLevelSeq])
      if (this.send(player, GameMsgType.DeltaAck, ack)) {
        player.ackedPlayerSeq = player.lastPlayerSeq
        player.ackedLevelSeq = player.lastLevelSeq
      }
    }
  }
}
