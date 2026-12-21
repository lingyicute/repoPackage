import test from 'node:test'
import assert from 'node:assert/strict'
import { magic } from '../magic.js'

test('timed magic expires independently of fixed stock and is isolated by player', () => {
  let now = 1000
  const { routes } = magic(() => now, 'test')
  const cast = id => routes['/account/consumable/consume_item1']({ user: { id: 'a' },
    body: { consumable_id: id, receiver_uuid: ['b'], consumable_count: -1 } }).body
  const active = id => routes['/account/buff/get_buffs1']({ user: { id } }).body.get_buffs
  const items = routes['/account/consumable/get_consumable_defs']().body.get_consumable_defs
  const byEffect = new Map(items.filter(x => x.buff_id).map(x => [x.buff_id, x.id]))
  const ids = [...byEffect.values()]
  for (const id of ids.slice(0, 64)) assert.equal(cast(id).consume_item, 'success')
  assert.equal(cast(ids[64]).consume_item, 'max_buffs')
  assert.equal(cast(ids[0]).consume_item, 'success')
  assert.equal(active('a').length, 64)
  assert.deepEqual(active('b'), [])
  now += 2 * 86400
  assert.deepEqual(active('a'), [])
  assert.equal(cast(ids[64]).consume_item, 'success')
  assert.ok(cast(ids[64]).get_consumables.every(x => x.quantity === 999))
})
