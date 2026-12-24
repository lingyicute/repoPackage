// One WebSocket per native host; the first binary message authenticates it.
import { WebSocketServer } from 'ws'
import { record, unpack, MAX_BATCH } from './records.js'
import { PacketCodec } from './protocol/PacketCodec.js'
import { PacketIds } from './protocol/PacketIds.js'
import { PlayerStore } from './domain/PlayerStore.js'
import { LevelStateStore } from './domain/LevelStateStore.js'
import { JoinService } from './features/join/JoinService.js'
import { LevelService } from './features/level/LevelService.js'
import { GameMessageService } from './features/gamemsg/GameMessageService.js'
import { AdmissionError } from './errors.js'

const MAX_PLAYERS = 8
const BAD_PACKET_LIMIT = 8
const MAX_PENDING_PER_IP = 8 // connections that have not joined yet
const stamp = level => (fields, msg) => console.log(`[room ${level}]`, msg ?? '', fields?.err?.message ?? (Object.keys(fields).length ? fields : ''))
export const logger = { info: stamp('info'), warn: stamp('warn'), error: stamp('error'), debug () {} }

// `allow(uuid, token)` decides who may join: a known account presenting its own 32-byte
// token (the `sig` from move_to_game). Friends can see each other's UUIDs, so a UUID alone proves nothing.
export function startRoom ({ allow = () => false, presence = () => {} } = {}) {
  const codec = new PacketCodec()
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_BATCH, perMessageDeflate: false })
  const sessions = new Set()
  const players = new PlayerStore({ maxPlayers: MAX_PLAYERS })
  const levels = new LevelStateStore({ logger })
  const write = (session, data) => {
    const { ws } = session
    if (session.finalized || session.overflow) return
    if (ws.readyState !== ws.OPEN || ws.bufferedAmount + data.length > MAX_BATCH) {
      // Don't mutate the roster in the middle of a broadcast.
      session.overflow = true
      queueMicrotask(() => finalizeSession(session, { reason: 'send_unavailable' }))
      return
    }
    ws.send(data)
    // Text is the latency echo; the adapter never passes it to the native receive clock.
    if (typeof data !== 'string') session.lastWrite = performance.now()
  }
  const send = (session, packet) => write(session, record(codec.encodeServer(packet)))
  const broadcaster = {
    send,
    broadcast (packet, { exceptSession } = {}) {
      for (const session of sessions) {
        if (!session.player || session === exceptSession) continue
        // One unreachable peer must not stop the packet reaching everybody else, nor fail the action of whoever triggered it.
        try { send(session, packet) } catch (error) { logger.warn({ err: error }, 'broadcast failed') }
      }
    }
  }

  const gameMessages = new GameMessageService({ players, levels, broadcaster, logger })
  const levelService = new LevelService({ players, levels, broadcaster, logger, gameMessages })

  const finalizeSession = (session, { removedPlayer, reason = 'socket_closed' } = {}) => {
    if (!session || session.finalized) return
    session.finalized = true
    sessions.delete(session)
    if (session.ws.readyState !== session.ws.CLOSED) session.ws.terminate()
    const player = players.removeBySession(session) ?? removedPlayer
    if (player) {
      logger.info({ playerId: player.id, levelId: player.levelId, reason,
        key: player.gameKey, badPackets: session.badPackets, states: player.receivedStates,
        durationMs: Math.round(performance.now() - session.started) }, 'player left')
      levelService.release(player)
      presence(player.uuid.toString(), null)
      broadcaster.broadcast({ id: PacketIds.PlayerLeft, payload: { playerId: player.id, reason: 0 } })
    }
  }

  const joinService = new JoinService({
    players,
    broadcaster,
    logger,
    onEvict: player => finalizeSession(player.session, { removedPlayer: player, reason: 'replaced' })
  })

  const reject = (session, reason) => {
    if (++session.badPackets >= BAD_PACKET_LIMIT) finalizeSession(session, { reason })
  }
  let nextSessionId = 1

  const receive = (session, data) => {
    let packet
    try { packet = codec.decodeClient(data) } catch { return reject(session, 'decode_failed') }

    if (session.connMagic === null) {
      if (packet.id !== PacketIds.JoinGame) return reject(session, 'expected_join')
      session.connMagic = packet.token
    } else if (packet.token !== session.connMagic) return reject(session, 'wrong_connection')
    if (packet.unknown) {
      // No packet class is registered for Disconnect, so it always arrives as `unknown`; the Disconnect branch below could never
      // run and a client that said goodbye stayed in the roster until the transport timeout.
      if (packet.id === PacketIds.Disconnect && session.player) finalizeSession(session, { reason: 'client_disconnect' })
      return
    }

    try {
      if (!session.player) {
        if (packet.id !== PacketIds.JoinGame) return
        if (!allow(packet.payload.uuid.toString(), packet.payload.sessionToken)) {
          logger.warn({}, 'join refused: unknown account or bad session token')
          return finalizeSession(session)
        }
        const player = joinService.join(session, packet.payload)
        gameMessages.seedLevel(player, packet.payload)
        levelService.ensureAuthority(player.levelId, player)
        presence(player.uuid.toString(), player.levelId, true)
        return
      }

      if (packet.id === PacketIds.LevelUpdate) {
        const { levelId, uuid } = session.player
        levelService.changeLevel(session, packet.payload)
        if (session.player.levelId !== levelId) presence(uuid.toString(), session.player.levelId)
      } else if (packet.id === PacketIds.GameMsg) gameMessages.handle(session, packet.payload)
      else if (packet.id === PacketIds.NetTimePing) {
        send(session, {
          id: PacketIds.NetTimePong,
          payload: { requestId: packet.payload.requestId, serverTime: Date.now() / 1000, offset: 0 }
        })
      }
    } catch (error) {
      if (error instanceof AdmissionError || packet.id === PacketIds.JoinGame) return finalizeSession(session)
      logger.warn({ err: error }, 'packet failed')
      reject(session, 'packet_failed')
    }
  }

  const upgrade = (req, socket, head, ip) => {
    if (req.url !== '/room/ws' || wss.clients.size >= 32 || req.headers.origin) return socket.destroy()
    // Anyone can open a socket, so one address must not hold every slot. Joined players don't count:
    // friends behind one NAT can still fill the room and reconnect.
    let pending = 0
    for (const session of sessions) if (!session.player && session.ip === ip) pending++
    if (pending >= MAX_PENDING_PER_IP) return socket.destroy()
    wss.handleUpgrade(req, socket, head, ws => {
      const now = performance.now()
      const session = { ws, ip, id: nextSessionId++, player: null, connMagic: null,
        badPackets: 0, started: now, lastWrite: now, seen: now }
      sessions.add(session)
      const end = () => finalizeSession(session)
      ws.on('error', () => finalizeSession(session, { reason: 'socket_error' }))
        .once('close', code => finalizeSession(session, { reason: `socket_closed_${code}` }))
      ws.on('pong', () => { if (session.player) session.seen = performance.now() })
      ws.on('message', (data, binary) => {
        if (session.finalized || session.overflow) return
        if (!binary) {
          const text = data.toString('utf8')
          if (session.player && /^p:\d{1,10}$/.test(text)) {
            write(session, text)
            return
          }
          return finalizeSession(session, { reason: 'invalid_text' })
        }
        const batch = unpack(data)
        if (!batch?.length || (!session.player && batch.length !== 1)) return finalizeSession(session, { reason: 'invalid_batch' })
        for (const packet of batch) {
          receive(session, packet)
          if (!session.player || session.finalized) return end()
        }
      })
    })
  }
  const heartbeat = setInterval(() => {
    for (const session of sessions) {
      if (performance.now() - session.seen > (session.player ? 18000 : 5000)) {
        finalizeSession(session, { reason: session.player ? 'pong_timeout' : 'join_timeout' })
      } else if (session.player && session.ws.readyState === session.ws.OPEN) {
        session.ws.ping()
      }
    }
  }, 5000).unref()
  // OkHttp consumes Ping internally. run-3 checks native receive age at
  // 1500 ms with peers (3000 ms solo), well before the transport timeout.
  const wake = Buffer.alloc(0)
  const tick = setInterval(() => {
    const now = performance.now()
    for (const session of sessions) {
      if (session.player && now - session.lastWrite >= 700) write(session, wake)
    }
    try { gameMessages.tick() } catch (error) { logger.error({ err: error }, 'tick failed') }
  }, 100).unref()
  return {
    upgrade,
    kick (uuid) { finalizeSession(players.getByUuid(uuid)?.session, { reason: 'kick' }) },
    friendMove: (viewer, friend, allowed) => gameMessages.friendMove(viewer, friend, allowed),
    levelOf (uuid) { return players.getByUuid(uuid)?.levelId },
    membersInLevel (levelId) { return players.listInLevel(levelId).map(player => player.uuid.toString()) },
    stop () {
      clearInterval(tick)
      clearInterval(heartbeat)
      for (const session of sessions) finalizeSession(session, { reason: 'shutdown' })
      wss.close()
    }
  }
}
