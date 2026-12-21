import { readFileSync } from 'node:fs'

const { get_consumable_defs, get_buff_defs } = JSON.parse(readFileSync(new URL('./assets/magic.json', import.meta.url), 'utf8'))
const items = new Map(get_consumable_defs.map(item => [item.id, item]))
const effects = new Map(get_buff_defs.map(buff => [buff.id, buff]))
// get_consumables is a snapshot, including in consume_item1. Never apply client deltas.
const get_consumables = get_consumable_defs.map(({ id }) => ({ consumable_id: id, quantity: 999, cooldown_until: 0 }))

export function magic (nowSec, get_buffs_sign) {
  const sessions = new Map()
  function active (id) {
    const now = nowSec()
    const buffs = sessions.get(id) ?? new Map()
    for (const [key, buff] of buffs) if (buff.active_until <= now) buffs.delete(key)
    return buffs
  }
  const snapshot = buffs => ({ get_buffs: [...buffs.values()], get_buffs_sign })

  function consume ({ user, body }) {
    const buffs = active(user.id)
    const item = items.get(body.consumable_id)
    const reply = consume_item => ({ body: { consume_item, get_consumables, ...snapshot(buffs) } })
    if (!item) return reply('invalid_consumable_def')
    // Event-only items (e.g. fireworks) have no timed buff. Only grant to the caller.
    if (item.buff_id) {
      const def = effects.get(item.buff_id)
      if (!buffs.has(def.id) && buffs.size >= 64) return reply('max_buffs')
      buffs.set(def.id, { buff_id: def.id, giver_user_id: user.id,
        active_until: nowSec() + Math.round(def.duration * 60), cooldown_until: 0 })
      sessions.set(user.id, buffs)
    }
    return reply('success')
  }

  function remove ({ user, body }) {
    const buffs = active(user.id)
    buffs.delete(body.buff_id)
    return { body: { result: 'success', remove_buff: 'success', ...snapshot(buffs) } }
  }

  return {
    resetMagic: id => sessions.delete(id),
    routes: {
      '/account/consumable/get_consumable_defs': () => ({ body: { get_consumable_defs } }),
      '/account/consumable/get_consumables1': () => ({ body: { get_consumables } }),
      '/account/consumable/consume_item1': consume,
      '/account/buff/get_buff_defs': () => ({ body: { get_buff_defs } }),
      '/account/buff/get_buffs1': ({ user }) => ({ body: snapshot(active(user.id)) }),
      '/account/buff/remove_buff1': remove
    }
  }
}
