import { readFileSync } from 'node:fs'

// Build 433304: the ten slots in 0x302e2f8 order, using the new account's
// set_outfit capture. Even an empty accessory is a real *_None item, not 0.
const defaults = {
  body: 3691343236, wing: 2245279351, hair: 1229053584, mask: 3663390882,
  neck: 3800884691, feet: 1532093990, horn: 3680499229, face: 3599986885,
  prop: 2035109393, hat: 1470462579
}
const slots = JSON.parse(readFileSync(new URL('./assets/outfit-slots.json', import.meta.url), 'utf8'))
const typeOf = new Map()
for (const [type, ids] of Object.entries(slots)) {
  for (const id of ids) typeOf.set(id, type)
}
for (const [type, id] of Object.entries(defaults)) {
  if (typeOf.get(id) !== type) throw new Error(`Missing default outfit: ${type}`)
}

const itemId = value => Number.isInteger(value) && value >= -0x80000000 && value <= 0xffffffff ? value >>> 0 : 0
const uint = (value, max) => Number.isInteger(value) && value >= 0 && value <= max ? value : 0
const byte = value => uint(value, 255)

// Project only fields read by 0x1abc0bc. Keep this separate from the player's
// own get_outfit: viewing a friend must never consume their first should_sync.
export function statueOutfit (outfit = {}) {
  const result = {}
  for (const [type, fallback] of Object.entries(defaults)) {
    const slot = outfit[type]
    const id = itemId(slot?.id)
    const valid = typeOf.get(id) === type
    const styles = valid ? slot : null
    result[type] = {
      id: valid ? id : fallback,
      tex: byte(styles?.tex), pat: byte(styles?.pat), mask: byte(styles?.mask),
      dye: typeof styles?.dye === 'string' ? styles.dye : '(none,none)'
    }
  }
  result.toolbelt = Array.from({ length: 5 }, (_, i) => {
    const id = itemId(outfit.toolbelt?.[i])
    return typeOf.get(id) === 'prop' ? id : defaults.prop
  })
  result.toolbeltSlot = uint(outfit.toolbeltSlot, 4)
  result.height = Number.isFinite(outfit.height) ? outfit.height : 0
  result.scale = Number.isFinite(outfit.scale) ? outfit.scale : 0
  result.voice = byte(outfit.voice)
  result.attitude = byte(Number(outfit.attitude))
  result.seed = uint(outfit.seed, 65535)
  result.refreshversion = uint(outfit.refreshversion, 0xffffffff)
  return result
}
