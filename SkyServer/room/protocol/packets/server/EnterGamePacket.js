import { PacketIds } from '../../PacketIds.js'
import { ProtocolError } from '../../../errors.js'
import { TgcUuid } from '../../types/TgcUuid.js'

const MAX_ENTER_GAME_PLAYERS = 8

// Roster codec 0x1acd638: u8 count, then per record [u8 netId][16B uuid][16B playerTag][u32 levelId].
// There is no compressed count and no padding on the wire. The client's
// NetPlayerBarn add path 0x1adb9dc stops at 8 players (cmp w8, #8).
export class EnterGamePacket {
  static id = PacketIds.EnterGame

  static encode (writer, packet) {
    const players = packet.players ?? []
    if (players.length > MAX_ENTER_GAME_PLAYERS) {
      throw new ProtocolError('EnterGame player list too large', { count: players.length, max: MAX_ENTER_GAME_PLAYERS })
    }
    writer.writeUInt8(players.length)
    for (const player of players) {
      writer.writeUInt8(player.netId ?? player.id ?? 0)
      const uuid = player.uuid instanceof TgcUuid ? player.uuid : new TgcUuid(player.uuid ?? Buffer.alloc(16))
      uuid.encode(writer)
      const tag = player.playerTag ?? Buffer.alloc(16)
      if (tag.length !== 16 || tag[15] !== 0) throw new ProtocolError('invalid roster player tag')
      writer.writeBytes(tag)
      writer.writeUInt32(player.levelId ?? 0)
    }
  }
}
