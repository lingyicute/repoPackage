// Snapshot frames carry the low byte of the 32-bit FNV-1a hash of the wire payload.
// An empty payload hashes to 0xc5.
export function fnv1a8 (buffer) {
  let hash = 0x811c9dc5
  for (let i = 0; i < buffer.length; i++) hash = Math.imul(hash ^ buffer[i], 0x01000193)
  return hash & 0xff
}
