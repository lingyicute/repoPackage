import { PacketIds } from '../../PacketIds.js'

// Inner NetGameMsg ids from the table at 0x5df960 (mapped by 0x1acc878).
export const GameMsgType = Object.freeze({
  NetRpc: 2,
  PlayerStateDelta: 3,
  Critters: 4,
  Affinity: 7,
  LevelDataElect: 8,
  LevelDataRevokeReq: 9,
  LevelDataRevoke: 10,
  LevelDataUpdate: 11,
  LevelDataHeartbeat: 12,
  DeltaAck: 14,
  MusicSync: 15,
  Metrics: 16,
  LevelDataNominee: 17,
  LookingForGroup: 25
})

// Outer NetMsg 14 body: [type u8][per-recipient key u8][sender netId u8][inner payload].
// The key is byte zero of the receiver's transport connection; the
// receiver drops the message unless it equals its own value (0x1ae76f8).
export class GameMsgPacket {
  static id = PacketIds.GameMsg

  static decode (reader) {
    const type = reader.readUInt8()
    const key = reader.readUInt8()
    const senderId = reader.readUInt8()
    return { type, key, senderId, payload: reader.readBytes(reader.remaining) }
  }

  static encode (writer, packet) {
    writer.writeUInt8(packet.type)
    writer.writeUInt8((packet.key ?? 0) & 0xff)
    // run-3 sends zero upstream. Only downstream RPC dispatch uses this ID.
    writer.writeUInt8(packet.type === GameMsgType.NetRpc ? (packet.senderId ?? 0) : 0)
    writer.writeBytes(packet.payload ?? Buffer.alloc(0))
  }
}
