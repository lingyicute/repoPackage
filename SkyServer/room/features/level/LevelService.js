import { PacketIds } from '../../protocol/PacketIds.js'

// The server elects one authority player per level and accepts level data only from that player.
export class LevelService {
  constructor ({ players, levels, broadcaster, logger, gameMessages }) {
    Object.assign(this, { players, levels, broadcaster, logger, gameMessages })
  }

  ensureAuthority (levelId, preferred) {
    const active = this.players.listInLevel(levelId)
    if (!active.length) {
      if (this.levels.getAuthority(levelId)) this.levels.revokeAuthority(levelId, { reason: 'level_empty' })
      this.gameMessages.levelBytes.delete(levelId)
      return undefined
    }
    let authority = this.levels.getAuthority(levelId)
    let changed = false
    if (!authority || !active.includes(authority)) {
      authority = preferred && active.includes(preferred) ? preferred : active[0]
      changed = this.levels.setAuthority(levelId, authority, {
        previousAuthorityPlayerId: this.levels.getAuthority(levelId)?.id,
        reason: 'ensure_authority'
      })
    }
    // A new election goes to the whole level. If nothing changed, only the player
    // who just arrived needs the current keyframe.
    if (changed) this.gameMessages.pushElect(levelId)
    else if (preferred && active.includes(preferred)) this.gameMessages.pushElect(levelId, preferred)
    return authority
  }

  changeLevel (session, payload) {
    const player = this.players.getBySession(session)
    if (!player) return
    const oldLevelId = player.levelId
    const oldKey = player.gameKey
    if (Number.isFinite(payload.levelChangeCount)) {
      const advance = ((payload.levelChangeCount & 0xff) - player.lvSeq + 256) & 0xff
      if (advance >= 128 || (advance === 0 && oldLevelId !== payload.levelId)) return
    }
    player.changeLevel(payload.levelId, payload.netVersion, payload.levelChangeCount)
    // LevelUpdate sends the same connection byte checked by GameMsg. Refresh
    // before the new election, even if this level has not sent a GameMsg yet.
    const changedMap = oldLevelId !== player.levelId
    const rekey = oldKey !== null && oldKey !== player.lvSeq
    this.gameMessages.setGameKey(player, player.lvSeq, { deferSync: changedMap || rekey })
    if (!changedMap) {
      if (rekey) {
        this.ensureAuthority(player.levelId, player)
        this.gameMessages.syncStatesTo(player)
      }
      return
    }

    const packet = { id: PacketIds.PlayerChangedLevel, payload: { playerId: player.id, levelId: player.levelId } }
    this.broadcaster.broadcast(packet, { exceptSession: session })
    this.ensureAuthority(player.levelId, player)
    this.gameMessages.syncStatesTo(player)
    if (this.levels.getAuthority(oldLevelId) === player) this.levels.revokeAuthority(oldLevelId, { reason: 'authority_left_level' })
    this.ensureAuthority(oldLevelId)
  }

  release (player) {
    const levelId = player.levelId
    if (this.levels.getAuthority(levelId) === player) this.levels.revokeAuthority(levelId, { reason: 'player_disconnected' })
    this.gameMessages.onLeave(player)
    this.ensureAuthority(levelId)
  }
}
