import { SnapshotReader } from '../protocol/snapshot/SnapshotReader.js'
import { SnapshotWriter } from '../protocol/snapshot/SnapshotWriter.js'
import { PLAYER_STATE_MAX_BYTES } from '../protocol/snapshot/constants.js'

export class Player {
  constructor ({ id, uuid, playerTag, session, levelId, netVersion, levelHash }) {
    this.id = id
    this.uuid = uuid
    this.playerTag = playerTag
    this.session = session
    this.levelId = levelId ?? 0
    this.netVersion = netVersion
    this.levelHash = levelHash
    this.lvSeq = 0 // Connect clears this counter, JoinGame does not carry it.
    this.levelUpdated = false // the counter wraps, so 0 alone does not mean "no LevelUpdate yet"
    this.gameKey = null
    this.outbox = []
    this.playerReader = new SnapshotReader({ maxDataLength: PLAYER_STATE_MAX_BYTES })
    this.levelReader = new SnapshotReader()
    this.playerWriter = new SnapshotWriter()
    this.levelWriter = new SnapshotWriter()
    this.lastPlayerSeq = 0
    this.lastLevelSeq = 0
    this.ackedPlayerSeq = 0
    this.ackedLevelSeq = 0
    this.receivedStates = 0
    this.state = null
    this.avatarRecovery = new Map() // source Player -> timing only; never store old frames
  }

  changeLevel (levelId, netVersion = this.netVersion, levelChangeCount = undefined) {
    if (levelId !== this.levelId) this.levelHash = undefined
    this.levelId = levelId
    this.levelUpdated = true
    this.lvSeq = Number.isFinite(levelChangeCount) ? (levelChangeCount & 0xff) : ((this.lvSeq + 1) & 0xff)
    this.netVersion = netVersion
  }
}
