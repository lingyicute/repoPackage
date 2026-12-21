// node tools/re/outfit-slots.js /path/to/OutfitDefs.json > assets/outfit-slots.json
import { readFileSync } from 'node:fs'

const slots = Object.create(null)
const seen = new Set()
for (const { name, type } of JSON.parse(readFileSync(process.argv[2], 'utf8'))) {
  let id = 0x811c9dc5
  for (const byte of Buffer.from(name)) id = Math.imul(id ^ byte, 0x01000193) >>> 0
  if (!type || !id || seen.has(id)) throw new Error(`Invalid or duplicate outfit: ${name}`)
  seen.add(id)
  // Some masks go in the face slot. Use the definition, not the name prefix.
  ;(slots[type] ??= []).push(id)
}
console.log(JSON.stringify(slots, null, 2))
