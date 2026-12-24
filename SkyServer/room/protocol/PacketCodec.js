import { BinaryReader } from './binary/BinaryReader.js'
import { BinaryWriter } from './binary/BinaryWriter.js'
import * as packets from './packets/index.js'
import { ProtocolError } from '../errors.js'

// Only packets this server reads or writes; anything else the client sends is ignored.
const packetTypes = new Map(Object.values(packets).filter(p => p.id !== undefined).map(p => [p.id, p]))

export class PacketCodec {
  decodeClient (buffer) {
    const reader = new BinaryReader(buffer)
    const token = reader.readUInt32()
    const id = reader.readUInt8()
    const sequence = reader.readUInt8()
    const packetType = packetTypes.get(id)

    if (!packetType?.decode) {
      const raw = reader.remaining > 0 ? reader.readBytes(reader.remaining) : Buffer.alloc(0)
      return {
        id,
        token,
        sequence,
        payload: { raw },
        unknown: true
      }
    }

    const payload = packetType.decode(reader)
    return {
      id,
      token,
      sequence,
      payload
    }
  }

  encodeServer (packet) {
    const packetType = packetTypes.get(packet.id)
    if (!packetType?.encode) {
      throw new ProtocolError('unknown server packet', { id: packet.id })
    }

    const hint = packet.payload?.payload?.length
    const writer = new BinaryWriter(hint ? 6 + hint : 256)
    writer.offset = 3
    packetType.encode(writer, packet.payload ?? {})
    writer.alignToByte()

    const payloadLength = writer.offset - 3
    if (payloadLength > 0x2100) {
      throw new ProtocolError('server packet payload too large', {
        id: packet.id,
        length: payloadLength,
        max: 0x2100
      })
    }

    // Server-to-client frame: [id u8][payload length u16 LE][payload]
    writer.buffer.writeUInt8(packet.id & 0xff, 0)
    writer.buffer.writeUInt16LE(payloadLength, 1)
    return writer.buffer.subarray(0, writer.offset)
  }
}
