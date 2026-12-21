// Binary WebSocket messages contain complete records. Never dispatch part of a malformed batch.
export const MAX_BATCH = 256 * 1024
export function record (data) {
  if (data.length > 0x2120) throw new RangeError('room record too large')
  const out = Buffer.allocUnsafe(2 + data.length)
  out.writeUInt16LE(data.length)
  data.copy(out, 2)
  return out
}

export function unpack (body, minimum = 6) {
  const packets = []
  for (let i = 0; i < body.length;) {
    if (i + 2 > body.length) return null
    const n = body.readUInt16LE(i)
    i += 2
    if (n < minimum || n > 0x2120 || i + n > body.length || packets.length >= 4096) return null
    packets.push(body.subarray(i, i + n))
    i += n
  }
  return packets
}
