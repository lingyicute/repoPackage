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

export const OUTFIT_SLOTS = Object.keys(defaults)

const isPlainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
const itemId = value => Number.isInteger(value) && value >= -0x80000000 && value <= 0xffffffff ? value >>> 0 : 0
const uint = (value, max) => Number.isInteger(value) && value >= 0 && value <= max ? value : 0
const byte = value => uint(value, 255)
const safeDye = value => typeof value === 'string' && value.length <= 64 && !/[\x00-\x1f\x7f]/.test(value) ? value : '(none,none)'
const safeFloat = value => Number.isFinite(value) && Math.abs(value) <= 1e6 ? value : 0

// Client hard-clamps height to [-3, 3] (larger = taller, -3 = chibi) and scale (overall size offset,
// factor 1 + 0.18 * scale -> 0.10x..1.54x) to [-5, 3] around neutral 0 (1.0x); new accounts randomize
// near 0 (height in [-0.5, 0.5], scale in [-0.1, 0.1]).
export const HEIGHT_MIN = -3
export const HEIGHT_MAX = 3
export const SCALE_MIN = -5
export const SCALE_MAX = 3
const inBounds = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
export const validHeight = v => inBounds(v, HEIGHT_MIN, HEIGHT_MAX)
export const validScale = v => inBounds(v, SCALE_MIN, SCALE_MAX)
export function parseBodyShape (input) {
  if (!isPlainObject(input) || !validHeight(input.height) || !validScale(input.scale)) return null
  const round = v => Math.round(v * 1e6) / 1e6 + 0 // `+ 0` turns -0 into 0
  return { height: round(input.height), scale: round(input.scale) }
}

export function validateOutfitInput (o) {
  if (!isPlainObject(o)) return false
  if (o.attitude != null && !['number', 'string'].includes(typeof o.attitude)) return false
  try {
    return Buffer.byteLength(JSON.stringify(o)) < 20000
  } catch {
    return false
  }
}

export function parseAdminOutfit (payload) {
  if (!isPlainObject(payload)) return null
  let candidate = payload
  if (Object.hasOwn(payload, 'outfit') && isPlainObject(payload.outfit)) candidate = payload.outfit
  else if (Object.hasOwn(payload, 'set_outfit') && isPlainObject(payload.set_outfit)) candidate = payload.set_outfit
  if (!validateOutfitInput(candidate)) return null
  for (const type of OUTFIT_SLOTS) {
    const slot = candidate[type]
    if (!isPlainObject(slot) || !Number.isInteger(slot.id)) return null
  }
  if (candidate.height != null && !validHeight(candidate.height)) return null
  if (candidate.scale != null && !validScale(candidate.scale)) return null
  if (candidate.toolbelt != null && (!Array.isArray(candidate.toolbelt) || candidate.toolbelt.length > 5)) return null
  return candidate
}

// Project only fields read by 0x1abc0bc. Keep this separate from the player's
// own get_outfit: viewing a friend must never consume their first should_sync.
export function statueOutfit (outfit = {}) {
  const src = isPlainObject(outfit) ? outfit : {}
  const result = {}
  for (const [type, fallback] of Object.entries(defaults)) {
    const slot = isPlainObject(src[type]) ? src[type] : null
    const id = itemId(slot?.id)
    const valid = typeOf.get(id) === type
    const styles = valid ? slot : null
    result[type] = {
      id: valid ? id : fallback,
      tex: byte(styles?.tex), pat: byte(styles?.pat), mask: byte(styles?.mask),
      dye: safeDye(styles?.dye)
    }
  }
  result.toolbelt = Array.from({ length: 5 }, (_, i) => {
    const id = itemId(src.toolbelt?.[i])
    return typeOf.get(id) === 'prop' ? id : defaults.prop
  })
  result.toolbeltSlot = uint(src.toolbeltSlot, 4)
  result.height = safeFloat(src.height)
  result.scale = safeFloat(src.scale)
  result.voice = byte(src.voice)
  result.attitude = byte(Number(src.attitude))
  result.seed = uint(src.seed, 65535)
  result.refreshversion = uint(src.refreshversion, 0xffffffff)
  return result
}
