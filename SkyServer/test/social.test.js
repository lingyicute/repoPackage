import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { skyCode, social } from '../social.js'

function fixture (notify) {
  const [a, b, c] = Array.from({ length: 3 }, randomUUID.bind(null, {}))
  const db = { users: Object.fromEntries([a, b, c].map(id => [id, { id, name: id, contacts: {}, invites: [], pages: [] }])) }
  const levels = new Map([[a, 101], [b, 102]])
  const { routes, connect, disconnect, presence, refreshStatues } = social({ db, notify, levelOf: id => levels.get(id), nowSec: () => 1000,
    friendMove: (viewer, id, allowed) => allowed() && levels.has(viewer) && levels.has(id)
      ? { target_id: id, level: levels.get(id), client_version: 5131, level_hash: 0 } : null,
    save () {}, outfitOf: () => ({}), currencyOf: () => ({}), room: () => ({ move_to_game: {} }) })
  const call = async (id, path, body = {}) => {
    const key = path.startsWith('/') ? '/service/relationship/api/v1' + path : '/account/' + path
    return (await routes[key]({ user: db.users[id], body })).body
  }
  return { a, b, c, call, connect, disconnect, levels, presence, changed: id => refreshStatues(db.users[id]) }
}

test('statue refresh respects visibility in both directions', async () => {
  const events = []
  const { a, b, c, call, connect, changed } = fixture((...args) => events.push(args))
  connect(a, b)
  connect(a, c)
  await call(b, 'set_friend_block', { friend: a, blocked: true })
  events.length = 0
  changed(a)
  assert.deepEqual(events, [[c, { type: 'friends_updated' }]])
  await call(a, '/set_friend_soft_delete', { friend: c, soft_deleted: true })
  events.length = 0
  changed(a)
  changed(b)
  changed(c)
  assert.deepEqual(events, [])
  assert.equal((await call(b, '/get_friend_statue', { friend_id: a })).result, 'not_found')
  assert.equal((await call(c, '/get_friend_statue', { friend_id: a })).result, 'not_found')
})

test('Sky Code uses only 59 bits, preserves leading zeros and ignores display separators', async () => {
  assert.equal(skyCode('562e82e5-8b62-47e1-bf89-2b5213b38100'), 'F29BA89V7080')
  assert.equal(skyCode('ffffffff-ffff-ffff-f800-000000000001'), '000000000001')
  const { a, b, c, call } = fixture()
  const { invite_token_id: token_id } = await call(a, 'create_invite', { invite_nickname: 'North' })
  const code = skyCode(token_id).toLowerCase().match(/..../g).join('-')
  assert.deepEqual(await call(b, 'code/verify', { code }), { result: 'ok', type: 'i', code: token_id })
  assert.equal((await call(b, 'delete_invite', { token_id })).invite_deleted, false)
  assert.equal((await call(a, 'accept_invite', { token_id })).invite_result, 'own_invite')
  assert.equal((await call(b, 'check_invite', { token_id })).invite_exists, true)
  const replies = await Promise.all([b, c].map(id => call(id, 'accept_invite', { token_id })))
  assert.deepEqual(replies.map(r => r.invite_result), ['success', 'not_available'])
  assert.equal((await call(a, 'get_invites')).invites[0].friend_id, b)
  assert.equal((await call(a, 'delete_invite', { token_id })).invite_deleted, true)
  assert.equal((await call(c, 'code/verify', { code })).result, 'not_found')
  assert.equal((await call(a, 'get_friends')).set_friends[0].nickname, 'North')
  assert.equal((await call(c, 'get_friends')).set_friends, null)
})

test('eight slots, cancellation and duplicate friendship', async () => {
  const { a, b, call, connect } = fixture()
  connect(a, b)
  for (let n = 1; n <= 8; n++) assert.equal((await call(a, 'create_invite')).invites.length, n)
  const full = await call(a, 'create_invite')
  assert.equal(full.result, 'not_available')
  const { token_id } = full.invites[0]
  assert.equal((await call(b, 'check_invite', { token_id })).invite_result, 'already_friends')
  await call(a, 'delete_invite', { token_id })
  assert.equal((await call(b, 'accept_invite', { token_id })).invite_result, 'not_found')
})

test('local settings, room presence, directional warp block, constellation and removal', async () => {
  const { a, b, c, call, connect, disconnect, levels } = fixture()
  connect(a, b)
  const friend = b, friend_id = b
  assert.equal((await call(a, 'set_friend_name', { friend, name: 'Sun' })).update_friends[0].nickname, 'Sun')
  for (const field of ['favorite', 'mute', 'warp_blocked']) await call(a, 'set_friend_' + field, { friend, [field]: true })
  const other = (await call(b, 'get_friends', { players: [a] })).set_friends[0]
  assert.equal(other.mute, false); assert.equal(other.favorite, false); assert.equal(other.warp_blocked, true)
  assert.equal((await call(a, 'get_friends', { players: [c] })).set_friends, null)
  assert.deepEqual((await call(a, 'get_online_friends')).online_friends, [{ friend_id, level_id: 102 }])
  assert.equal((await call(b, 'join_friend_game', { friend_id: a })).is_joinable, false)
  assert.deepEqual((await call(a, 'join_friend_game', { friend_id: b.toUpperCase() })).move_to_game,
    { target_id: b, level: 102, client_version: 5131, level_hash: 0 })
  levels.delete(b)
  assert.equal((await call(a, 'join_friend_game', { friend_id })).is_joinable, false)
  const pages = [{ name: 'Stars', friends: [{ friend_id, constellation_node_index: 2 }] }]
  assert.equal((await call(a, '/update_friend_constellation_pages', { pages })).status, 'OK')
  assert.deepEqual((await call(a, 'get_friend_statues')).constellation_friend_pages, pages)
  assert.equal((await call(a, '/get_friend_statue', { friend_id })).friend_statue.nickname, 'Sun')
  await call(a, 'set_friend_block', { friend, blocked: true })
  assert.equal((await call(a, 'get_blocked_friends')).set_blocked_friends.friends[0].local_blocked, true)
  assert.equal((await call(b, 'get_friends')).set_friends[0].they_blocked, true)
  assert.deepEqual((await call(b, 'get_friend_statues')).set_friend_statues, [])
  await call(a, 'set_friend_block', { friend, blocked: false })
  assert.equal((await call(a, '/batch_set_friend_soft_delete', { friend_ids: [b, c], soft_deleted: true })).result, 'not_found')
  assert.equal((await call(a, '/get_soft_deleted_friend_by_id', { friend_id })).is_soft_deleted, false)
  await call(a, '/set_friend_soft_delete', { friend, soft_deleted: true })
  assert.equal((await call(b, '/get_soft_deleted_friend_by_id', { friend_id: a })).is_soft_deleted, true)
  assert.deepEqual((await call(b, 'get_online_friends')).online_friends, [])
  disconnect(a, b)
  connect(a, b)
  assert.deepEqual((await call(a, 'get_friend_statues')).constellation_friend_pages[0].friends, [])
})

test('light gifts are directed, idempotent while pending and claimable once', async () => {
  const { a, b, c, call, connect } = fixture()
  connect(a, b)
  const send = id => call(id, '/free_gifts/send', { target: b, gift_type: 'gift_heart_wax' })
  assert.equal((await send(c)).result, 'not_found')
  const gift = (await send(a)).sent_free_gift
  assert.deepEqual((await send(a)).sent_free_gift, gift)
  assert.deepEqual((await call(b, '/free_gifts/get_pending')).set_recvd_free_gifts, [gift])
  const claim = id => call(id, '/free_gifts/claim', { from_id: a, gift_id: gift.gift_id })
  assert.equal((await claim(c)).result, 'not_found')
  assert.equal((await claim(b)).delete_claimed_free_gift, gift.gift_id)
  assert.equal((await claim(b)).result, 'not_found')
  assert.deepEqual((await call(a, '/free_gifts/get_pending')).set_sent_free_gifts, [])
})

test('in-world candle needs a live peer in the same level, and respects blocking', async () => {
  const { a, b, call, levels } = fixture()
  const give = ability_id => call(a, 'give_candle', { recv_user: b + ':ad003482', ability_id, ability_cost: 1, pos: [0, 0, 0], level_id: 101 })
  assert.equal((await give(1)).result, false)
  levels.set(b, 101)
  assert.equal((await give(11)).result, false)
  assert.equal((await give(2)).result, false)
  assert.equal((await give(1)).result, true)
  assert.equal((await give(1)).set_friend_count, 1)
  assert.equal((await call(b, 'get_friends')).set_friends[0].friend_id, a)
  await call(b, 'set_joinable', { joinable: false })
  assert.equal((await call(a, 'join_friend_game', { friend_id: b })).is_joinable, false)
  await call(b, 'set_joinable', { joinable: true })
  assert.equal((await call(a, 'join_friend_game', { friend_id: b })).is_joinable, true)
  await call(b, 'set_friend_block', { friend: a, blocked: true })
  assert.equal((await give(1)).result, false)
})

test('presence reaches only active contacts and uses the recipient’s name and mute preferences', async () => {
  const events = []
  const { a, b, call, connect, presence } = fixture((id, event) => events.push([id, event]))
  connect(a, b, 'North')
  presence(b, 101, true)
  assert.deepEqual(events.pop(), [a, { type: 'online', friend_id: b, level_id: 101, show_alert: true, nickname: 'North' }])
  presence(b, 102)
  assert.equal(events.pop()[1].show_alert, false)
  await call(a, 'set_friend_mute', { friend: b, mute: true })
  presence(b, 101, true)
  assert.equal(events.pop()[1].show_alert, false)
  presence(b, null)
  assert.deepEqual(events.pop(), [a, { type: 'offline', friend_id: b }])
  await call(a, 'set_friend_block', { friend: b, blocked: true })
  assert.deepEqual(events.pop(), [b, { type: 'friends_updated' }])
  presence(b, 102, true)
  presence(a, 101, true)
  assert.deepEqual(events, [])
})

test('restoring a deleted pair needs a fresh invitation and cannot override a block', async () => {
  const { a, b, connect, call } = fixture()
  connect(a, b)
  const invite = async () => ({ token_id: (await call(a, 'create_invite')).invite_token_id })
  const old = await invite()
  await call(b, '/set_friend_soft_delete', { friend: a, soft_deleted: true })
  assert.equal((await call(b, 'accept_invite', old)).invite_accepted, false)
  const fresh = await invite()
  await call(a, 'set_friend_block', { friend: b, blocked: true })
  assert.equal((await call(b, 'accept_invite', fresh)).invite_accepted, false)
  await call(a, 'set_friend_block', { friend: b, blocked: false })
  const restored = await call(b, 'accept_invite', fresh)
  assert.equal(restored.invite_accepted, true)
  assert.equal(restored.set_friend_count, 1)
  assert.equal(restored.update_friends[0].soft_deleted, false)
  assert.equal((await call(a, 'get_friend_statues')).set_friend_statues.length, 1)
})

test('pairing from the console again restores a deleted friend but keeps blocks', async () => {
  const { a, b, connect, call } = fixture()
  connect(a, b)
  await call(b, '/set_friend_soft_delete', { friend: a, soft_deleted: true })
  connect(a, b)
  assert.equal((await call(a, 'get_friend_statues')).set_friend_statues.length, 1)
  await call(a, 'set_friend_block', { friend: b, blocked: true })
  connect(a, b)
  assert.equal((await call(a, 'get_friends')).set_friends[0].local_blocked, true)
})

test('full invite menu retains recent receipts and all pending rows', async () => {
  const { a, b, c, call } = fixture()
  const create = async () => (await call(a, 'create_invite')).invite_token_id
  const oldest = await create()
  await call(b, 'accept_invite', { token_id: oldest })
  const latest = await create()
  await call(c, 'accept_invite', { token_id: latest })
  const pending = []
  for (let i = 0; i < 7; i++) pending.unshift(await create())
  assert.deepEqual((await call(a, 'get_invites')).invites.map(i => i.token_id), [...pending, latest])
})

test('friend transfer checks the destination again after awaiting room lookup', async () => {
  const { a, b, call, connect, levels } = fixture()
  connect(a, b)
  const move = call(a, 'join_friend_game', { friend_id: b })
  levels.delete(b)
  assert.equal((await move).is_joinable, false)
  levels.set(b, 103)
  const pending = call(a, 'join_friend_game', { friend_id: b })
  await call(b, 'set_friend_warp_blocked', { friend: a, warp_blocked: true })
  assert.equal((await pending).is_joinable, false)
})
