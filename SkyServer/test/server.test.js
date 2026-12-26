import test, { mock } from 'node:test'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { record, unpack } from '../room/records.js'
import { BinaryWriter } from '../room/protocol/binary/BinaryWriter.js'
import { SnapshotReader } from '../room/protocol/snapshot/SnapshotReader.js'
import { rawFrame } from '../room/protocol/snapshot/SnapshotWriter.js'
import { JoinGamePacket, GameMsgPacket, GameMsgType } from '../room/protocol/packets/index.js'
import { PacketIds } from '../room/protocol/PacketIds.js'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, renameSync, mkdirSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.SKY_DATA = join(mkdtempSync(join(tmpdir(), 'sky-')), 'data.json')
process.env.SKY_ADMIN_PASSWORD = 'adminpassword'
process.env.SKY_TRUST_PROXY = '1'
const { server } = await import('../server.js')
await new Promise(r => server.listen(0, r))
const base = `http://127.0.0.1:${server.address().port}`
const call = (path, { method = 'POST', body, headers = {} } = {}) =>
  fetch(base + path, { method, redirect: 'manual', headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) }).then(async r => ({ status: r.status, headers: r.headers, json: await r.json().catch(() => null) }))
const admin = (method, p, body, extra = {}) => call('/admin/api/' + p, { method, body, headers: { ...extra, authorization: 'Basic ' + Buffer.from('a:adminpassword').toString('base64') } })

async function webLogin (name, password, extra = {}) { // what the client WebView + auth/login do
  const form = await fetch(base + '/account/auth/sky_signin', { method: 'POST', redirect: 'manual', headers: { ...extra, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username: name, password }) })
  if (form.status !== 302) return null
  const red = await call(form.headers.get('location'), { method: 'GET' })
  const r = await call('/account/auth/login', { body: { type: 'Steam', external_credentials: { signature: red.json.token }, device: crypto.randomUUID() } })
  return r.json && { ...r.json, id: red.json.id, headers: r.headers }
}

const RESOURCES = ['device_capabilities', 'userdata', 'set_friends', 'set_friend_statues', 'online_friends', 'set_rank', 'currency', 'forge_rates',
  'motd', 'outfit_defs', 'achievements', 'achievement_stats', 'relationship_defs', 'questionnaires', 'event_schedule', 'set_world_quests', 'iap_list', 'invite_list',
  'unlocks', 'get_shop', 'spirit_shops', 'collectibles', 'wing_buffs', 'gift_messages', 'set_app_badge_number', 'get_consumable_defs', 'get_consumables',
  'get_buff_defs', 'get_buffs', 'get_lootboxes', 'checkpoints', 'generic_shop_defs', 'external_account_friends', 'serendipity_matches', 'get_star_tag_defs',
  'status_unlocks', 'free_gifts', 'get_map_defs', 'achievement_defs', 'achievement_stats_tracking', 'event_currency_defs', 'infractions', 'get_user_profile',
  'emote_sequences', 'video_defs', 'radiance_spawn_defs', 'messages']
const STATUS_UNLOCKS = ['OnboardedInMainstreet', 'OnboardedInStorySpace', 'MainstreetFinishedOnboarding', 'FinishedIntro', 'PlayedFlyingIntro', 'LearnedResume',
  'DayStatueForm', 'SunsetStatueForm', 'DuskStatueForm', 'NightStatueForm', 'RainStatueForm', 'StormStatueForm',
  'XXDepositingQueueddawn', 'XXDepositingQueuedprairie', 'XXDepositingQueuedrain', 'XXDepositingQueuedsunset', 'XXDepositingQueueddusk', 'XXDepositingQueuednight']
const decodeUserdata = data => JSON.parse(Buffer.from(data, 'base64').toString('utf8'))

test('admin needs password; client create and Local guest login are refused', async () => {
  assert.equal((await call('/admin/api/state', { method: 'GET' })).status, 401)
  assert.equal((await call('/account/auth/password_register', { body: { username: 'x', password: 'secret12' } })).status, 401)
  const badCreate = { type: 'Local', device_name: 'x', device_key: 'x', sig: 'x' }
  for (const body of [{}, badCreate, { type: 'Steam' }]) {
    const r = await call('/account/auth/create', { body })
    assert.equal(r.status, 403); assert.equal(r.json.result, 'invalid')
  }
  for (const body of [{ type: 'Local' }, { type: 'Local', user: 'x', key: '00' }, { type: 'Google', external_credentials: { signature: 'x' } }]) {
    const r = await call('/account/auth/login', { body })
    assert.equal(r.status, 403); assert.equal(r.json.result, 'invalid')
  }
  assert.equal((await call('/account/auth/login', { body: { type: 'Steam', external_credentials: { signature: 'bad.token' } } })).status, 401)
  assert.equal((await call('/account/auth/oauth_redirect?type=Steam&code=bad', { method: 'GET' })).status, 401)
})

test('radio is session-bound, isolated from game API and requires room presence', async () => {
  const name = 'radioTest', password = 'secret12'
  assert.equal((await admin('POST', 'user', { name, password })).status, 200)
  const form = await call('/account/auth/sky_signin', { body: { username: name, password } })
  const { id, token } = (await call(form.headers.get('location'), { method: 'GET' })).json
  const headers = { 'x-radio-key': createHash('sha256').update('radio:' + token).digest('hex') }
  const poll = () => call('/radio/poll', { headers, body: {} })
  assert.equal((await poll()).status, 401)
  await call('/account/auth/login', { body: { type: 'Steam', external_credentials: { signature: token } } })
  assert.deepEqual((await poll()).json, { cmd: 'idle' })
  assert.equal((await call('/account/get_friends', { headers })).status, 401)
  assert.equal((await call('/admin/api/radio', { headers })).status, 401)
  assert.equal((await admin('POST', 'radio', { url: 'https://example.org/a.mp3' })).status, 400)
  await admin('DELETE', 'user', { id })
  assert.equal((await poll()).status, 401)
})

test('console creates users, login response, fixed values, outfit, unlocks, friends and invites', async () => {
  for (const n of ['alice', 'bob', 'carol']) assert.equal((await admin('POST', 'user', { name: n, password: 'secret12' })).status, 200)
  const { users } = (await admin('GET', 'state')).json
  const id = n => users.find(u => u.name === n).id
  assert.equal(await webLogin('alice', 'wrong'), null)
  const a = await webLogin('alice', 'secret12')
  await webLogin('bob', 'secret12') // login alone does not imply room presence
  // Official 0.35.6 auth/login shape: session is in the body, never a header; no result/access_token/server_ts.
  assert.equal(a.session.length, 32); assert.match(a.session, /^[0-9a-f]{32}$/)
  assert.equal(a.headers.get('x-session-token'), null)
  assert.equal(a.result, undefined); assert.equal(a.access_token, undefined); assert.equal(a.server_ts, undefined)
  assert.equal(a.when_created > 0, true); assert.equal(a.previous_anniversary, 0); assert.equal(a.next_anniversary, a.when_created + 31536000)
  assert.deepEqual(a.authinfo, { user: a.id, device: a.authinfo.device, key: a.authinfo.key })
  assert.match(a.authinfo.key, /^[0-9a-f]{64}$/)
  assert.deepEqual(a.resource_list, RESOURCES)
  assert.deepEqual(a.external_links, []); assert.equal(a.player_badge_type, -1)
  const as = { 'x-session-token': a.session }

  assert.deepEqual((await call('/account/get_friends', { headers: as })).json, { set_friends: null })
  assert.deepEqual((await call('/account/get_friend_statues', { headers: as })).json, { set_friend_statues: [], constellation_friend_pages: [] })

  await admin('POST', 'friend', { a: id('alice'), b: id('bob') })
  const fr = (await call('/account/get_friends', { headers: as })).json
  assert.equal(fr.friends, undefined)
  assert.deepEqual(fr.set_friends.map(f => f.friend_id), [id('bob')])
  assert.equal(fr.set_friends[0].nickname, 'bob'); assert.equal(fr.set_friends[0].rank.is_beginner, false)
  // Bob has never logged in. Both cache fill and single lookup need real item IDs.
  const defaults = fr.set_friends[0].outfit
  assert.deepEqual([defaults.body.id, defaults.wing.id, defaults.hair.id, defaults.mask.id],
    [3691343236, 2245279351, 1229053584, 3663390882])
  const single = '/service/relationship/api/v1/get_friend_statue'
  const bob = { headers: as, body: { friend_id: id('bob') } }
  assert.deepEqual((await call(single, bob)).json.friend_statue.outfit, defaults)
  assert.deepEqual((await call('/account/get_friend_statues', { headers: as })).json.set_friend_statues[0].outfit, defaults)
  assert.deepEqual((await call('/account/get_remote_outfit', { headers: as, body: { target: id('bob') } })).json, { get_remote_outfit: defaults })
  assert.equal((await call('/account/get_remote_outfit', { headers: as, body: { target: '00000000-0000-0000-0000-000000000000' } })).status, 404)
  assert.equal((await call('/account/get_remote_outfit', { body: { target: id('bob') } })).status, 401)
  const { abilities, hints } = fr.set_friends[0]
  assert.deepEqual(hints, [])
  assert.equal(abilities.length, 75)
  for (const id of [1, 2, 6, 8, 104]) assert.ok(abilities.includes(id))
  for (const id of [7, 11, 26, 53, 254]) assert.ok(!abilities.includes(id))
  const online = (await call('/account/get_online_friends', { headers: as })).json
  assert.deepEqual(online.online_friends, [])

  // currency is always 9999 candles / 520 hearts / 920 ascended candles (prestige) and never saved
  await call('/account/add_currency', { headers: as, body: { currency_type: 'candles', amount: 99 } })
  assert.deepEqual((await call('/account/get_currency', { headers: as })).json, { currency: { candles: 9999, heart: 520, prestige: 920 } })
  assert.equal((await call('/account/get_rank', { headers: as })).json.set_rank.is_beginner, false)

  // get_outfit starts as should_sync; requests use `outfit`; response uses `set_outfit` in 0x1abc0bc shape.
  assert.deepEqual((await call('/account/get_outfit', { headers: as })).json, { result: 'should_sync' })
  const sent = { body: { id: 9501707, tex: 1, pat: 2, mask: 3, dye: '(red,blue)' }, wing: { id: 2245279351, tex: 0, pat: 0, mask: 0, dye: '(none,none)' },
    hat: { id: 7, tex: 0, pat: 0, mask: 0, dye: '(none,none)' }, toolbelt: [2035109393], toolbeltSlot: 0, height: 0.5, scale: 1, voice: 2, attitude: 0, seed: 3, refreshversion: 4 }
  const set = (await call('/account/set_outfit', { headers: as, body: { outfit: sent } })).json
  for (const outfit of [null, [], { attitude: {} }, { mask: '光'.repeat(7000) }]) {
    assert.equal((await call('/account/set_outfit', { headers: as, body: { outfit } })).status, 400)
  }
  assert.deepEqual((await call('/account/get_outfit', { headers: as })).json, set)
  assert.equal(set.result, 'ok'); assert.equal(set.outfit, undefined)
  assert.deepEqual(set.set_outfit.body, sent.body); assert.equal(set.set_outfit.wing.id, 2245279351)
  assert.equal(set.set_outfit.hat.id, defaults.hat.id); assert.equal(set.set_outfit.prop.id, defaults.prop.id)
  assert.equal(set.set_outfit.refreshversion, 4); assert.equal(set.set_outfit.voice, 2); assert.equal(set.set_outfit.seed, 3)
  assert.equal(set.set_outfit.height, 0.5); assert.equal(set.set_outfit.scale, 1); assert.equal(set.set_outfit.attitude, 0)
  const got = (await call('/account/get_outfit', { headers: as })).json
  assert.equal(got.result, 'ok'); assert.deepEqual(got.set_outfit, set.set_outfit)
  const changed = (await call('/account/set_outfit', { headers: as, body: { outfit: { wing: { id: 9 } } } })).json
  assert.equal(changed.result, 'ok'); assert.deepEqual(changed.set_outfit, defaults)

  // every outfit/constellation item is unlocked; the captured response has no unlocks_version
  async function catalog (key, total, version) {
    const rows = []
    for (let o = 0; o < total; o += 1000) {
      const { status, json } = await call(`/account/get_${key}`, { headers: as, body: { o, l: 1000, v: o ? version ?? 0 : 0 } })
      assert.equal(status, 200)
      assert.equal(json[`${key}_total_count`], total)
      assert.equal(json[`${key}_version`], version)
      assert.equal(json[key].length, Math.min(1000, total - o))
      assert.ok(Buffer.byteLength(JSON.stringify(json)) <= 0x63fff)
      rows.push(...json[key])
    }
    return rows
  }
  const unlocks = await catalog('unlocks', 3998)
  const owned = new Set(unlocks.map(x => x.name))
  assert.equal(owned.size, unlocks.length)
  for (const name of JSON.parse(readFileSync(new URL('../unlocks.json', import.meta.url)))) assert.ok(owned.has(name), name)
  const spirit_shops = await catalog('spirit_shops', 2502, 433153)
  assert.deepEqual(spirit_shops, JSON.parse(readFileSync(new URL('../assets/progression.json', import.meta.url))).shops)
  for (const { nm, typ } of spirit_shops) {
    if (typ !== 'quest' || /^quest_(ap|trust_moment)/.test(nm)) assert.ok(owned.has(nm), nm)
  }
  assert.ok(owned.has('ap06unlock_ap09_fetch_01_quest_done'))
  assert.ok(unlocks.some(x => x.name === 'CharSkyKid_Body_Ghost' && x.ack === true))
  // a fresh login still shows the fixed defaults
  const a2 = await webLogin('alice', 'secret12')
  assert.deepEqual((await call('/account/get_currency', { headers: { 'x-session-token': a2.session } })).json.currency, { candles: 9999, heart: 520, prestige: 920 })

  // Local login is refused even with the key issued by a real web login (no guest/resume bypass)
  const local = await call('/account/auth/login', { body: { type: 'Local', user: a2.authinfo.user, device: a2.authinfo.device, key: a2.authinfo.key } })
  assert.equal(local.status, 403); assert.equal(local.json.result, 'invalid')

  // invite flow: carol invites, alice accepts
  const c = await webLogin('carol', 'secret12'), cs = { 'x-session-token': c.session }
  const tok = (await call('/account/create_invite', { headers: cs, body: { invite_nickname: '晨星' } })).json.invite_token_id
  const code = (await import('../social.js')).skyCode(tok)
  const headers = { 'x-session-token': (await webLogin('alice', 'secret12')).session }
  const verified = (await call('/account/code/verify', { headers, body: { code } })).json
  assert.deepEqual(verified, { result: 'ok', type: 'i', code: tok })
  const acc = (await call('/account/accept_invite', { headers, body: { token_id: verified.code, invite_nickname: '晚星' } })).json
  assert.equal(acc.update_friends[0].nickname, '晚星')
  assert.equal((await call('/account/get_invites', { headers: cs })).json.invites[0].friend_id, a.id)
  const statue = (await call('/account/get_friend_statues', { headers: cs, body: { max: 150, sort_ver: 1 } })).json.set_friend_statues[0]
  assert.deepEqual(statue.abilities, abilities)
  assert.deepEqual(acc.update_friends[0].abilities, abilities)
  assert.equal(statue.nickname, '晨星')
  // Alice's last save contains only an unknown wing. Don't expose an empty model.
  assert.deepEqual(statue.outfit, defaults)
  const dress = { id: 9501707, tex: 1, pat: 2, mask: 3, dye: '(red,blue)' }
  const outfit = { body: dress, wing: { id: 0 }, hair: { id: 2576690543 }, mask: dress,
    face: { id: 1600525874 }, height: 0.2, scale: 0, refreshversion: 3, attitude: 4, privateKey: 'ignored' }
  await call('/account/set_outfit', { headers, body: { outfit } })
  const expected = { ...defaults, body: dress, hair: { ...defaults.hair, id: 2576690543 },
    face: { ...defaults.face, id: 1600525874 }, height: 0.2, refreshversion: 3, attitude: 4 }
  const detail = (await call(single, { headers: cs, body: { friend_id: a.id } })).json.friend_statue
  assert.deepEqual(detail.outfit, expected)
  assert.deepEqual((await call('/account/get_friend_statues', { headers: cs })).json.set_friend_statues[0], detail)
  assert.deepEqual((await call('/account/get_friends', { headers: cs })).json.set_friends[0].outfit, expected)
  assert.deepEqual((await call('/account/get_remote_outfit', { headers: cs, body: { target: a.id } })).json, { get_remote_outfit: expected })
  // Blocking hides the real remote outfit behind default slots, never zeros.
  await call('/account/set_friend_block', { headers: cs, body: { friend: a.id, blocked: true } })
  assert.deepEqual((await call('/account/get_remote_outfit', { headers: cs, body: { target: a.id } })).json, { get_remote_outfit: defaults })
  await call('/account/set_friend_block', { headers: cs, body: { friend: a.id, blocked: false } })
  // Strangers (non-friends) in the same room also query get_remote_outfit; viewing Bob never consumes his should_sync.
  const bLogin = await webLogin('bob', 'secret12'), bs = { 'x-session-token': bLogin.session }
  assert.deepEqual((await call('/account/get_outfit', { headers: bs })).json, { result: 'should_sync' })
  assert.deepEqual((await call('/account/get_remote_outfit', { headers: cs, body: { target: bLogin.id } })).json, { get_remote_outfit: defaults })
  assert.deepEqual((await call('/account/get_outfit', { headers: bs })).json, { result: 'should_sync' })
  const trust = (await call('/service/trust/api/v1/get', { headers: cs, body: { players: [a.id, id('bob')] } })).json
  assert.deepEqual(trust.players.map(x => [x.target_player, x.tier, x.xp]), [[a.id, 7, 4600]])
  const disk = JSON.parse(readFileSync(process.env.SKY_DATA))
  assert.equal(disk.users[c.id].contacts[a.id].nickname, '晨星')
  assert.equal(disk.users[a.id].contacts[c.id].nickname, '晚星')
  assert.equal(acc.invite_accepted, true); assert.equal(acc.invite_friend_id, id('carol'))
  assert.deepEqual(acc.update_friends.map(f => f.friend_id), [c.id]); assert.equal(acc.set_friend_count, 2)
  assert.equal((await admin('GET', 'state')).json.friends.length, 2)
  // console removes the friendship / user
  await admin('DELETE', 'friend', { a: id('alice'), b: id('carol') })
  assert.equal((await admin('GET', 'state')).json.friends.length, 1)
  await admin('DELETE', 'user', { id: id('bob') })
  assert.equal((await admin('GET', 'state')).json.friends.length, 0)
})

test('default old account: CandleSpace (Home) default, all maps, persisted userdata/status unlocks/stats', async () => {
  assert.equal((await admin('POST', 'user', { name: 'olduser', password: 'secret12' })).status, 200)
  const { users } = (await admin('GET', 'state')).json
  const uid = users.find(u => u.name === 'olduser').id
  const login = await webLogin('olduser', 'secret12'), as = { 'x-session-token': login.session }
  assert.equal(login.id, uid)

  // default status unlocks: onboarding finished + all six realm portals, no version field
  const su = (await call('/service/status/api/v1/get_unlocks', { headers: as })).json
  assert.equal(su.status_unlocks_version, undefined)
  assert.equal(su.status_unlocks_total_count, su.status_unlocks.length)
  const page = (await call('/service/status/api/v1/get_unlocks', { headers: as, body: { o: 1, l: 2 } })).json
  assert.deepEqual(page.status_unlocks, su.status_unlocks.slice(1, 3))
  assert.equal(page.status_unlocks_total_count, su.status_unlocks.length)
  const names = su.status_unlocks.map(x => x.name)
  assert.equal(new Set(names).size, names.length)
  for (const n of [...STATUS_UNLOCKS, 'first_loaded_Dawn', 'first_loaded_MainStreet', 'MainstreetDawnIntro',
    'MainstreetFinishedStorm', 'timeline:dawn:1842807106', 'timeline:mainstreet:3384674047',
    'ap06unlock_ap20_fetch_10_claimFx', 'ap06unlock_ap07_fetch_01_claimFx', 'ap06unlock_ap26_fetch_04_claimFx']) {
    assert.ok(names.includes(n), n)
  }
  for (let i = 1; i <= 5; i++) assert.ok(names.includes(`ap06unlock_ap18_fetch_0${i}_claimFx`))
  assert.equal(names.filter(n => n.endsWith('_claimFx')).length, 72)
  assert.ok(su.status_unlocks.every(x => x.type === 'level' && x.ack === true && x.unlocked_at > 0))
  // add_unlock writes a server timestamp (response echoes 0) and repeated names update instead of duplicating
  const added = (await call('/service/status/api/v1/add_unlock', { headers: as, body: { name: 'first_loaded_TestLevel', ack: false } })).json
  assert.deepEqual(added, { result: 'ok', update_status_unlocks: [{ name: 'first_loaded_TestLevel', type: 'level', ack: false, unlocked_at: 0 }] })
  const su2 = (await call('/service/status/api/v1/get_unlocks', { headers: as })).json
  assert.equal(su2.status_unlocks_total_count, names.length + 1)
  const item = su2.status_unlocks.find(x => x.name === 'first_loaded_TestLevel')
  assert.equal(item.ack, false); assert.equal(item.type, 'level'); assert.ok(item.unlocked_at > 0)
  await call('/service/status/api/v1/add_unlock', { headers: as, body: { name: 'first_loaded_TestLevel', ack: true } })
  const su3 = (await call('/service/status/api/v1/get_unlocks', { headers: as })).json
  assert.equal(su3.status_unlocks_total_count, names.length + 1)
  assert.equal(su3.status_unlocks.filter(x => x.name === 'first_loaded_TestLevel').length, 1)
  assert.equal(su3.status_unlocks.find(x => x.name === 'first_loaded_TestLevel').ack, true)
  assert.equal(su3.status_unlocks.find(x => x.name === 'first_loaded_TestLevel').unlocked_at, item.unlocked_at)
  assert.equal((await call('/service/status/api/v1/add_unlock', { headers: as, body: { name: '' } })).status, 400)

  // first userdata call (time=0) returns the server preset old-account data with time>0 (client ignores data when time<=local)
  const ud0 = (await call('/account/userdata', { headers: as, body: { time: 0, version: 3, data: 'ignored' } })).json.userdata
  assert.ok(Number.isInteger(ud0.time) && ud0.time > 0); assert.equal(ud0.version, 3); assert.equal(Buffer.from(ud0.data, 'base64').toString().endsWith('\0'), false)
  const raw0 = Buffer.from(ud0.data, 'base64').toString('utf8')
  const d0 = JSON.parse(raw0)
  assert.equal(raw0, JSON.stringify(Object.fromEntries(Object.keys(d0).sort().map(k => [k, d0[k]]))))
  assert.equal(d0.misc.preferredHomeLevel, 1); assert.equal(d0.misc.submitTutorialEvents, true)
  assert.equal(d0.tutorial.lastTeleportHomeTime, 2187878272); assert.equal(d0.tutorial.lastJoinRandomGameTime, 2187878272)
  assert.equal(d0.menu.emote_groups[0].name, 'Favorites'); assert.deepEqual(d0.menu.emote_groups[0].emotes[0], { id: 2253933824, level: 1, type: 1 })
  assert.deepEqual(d0.achievements.daily_quests_activated, [false, false, false, false])

  // time>0 accepts client data (with trailing NUL), stores/returns time/version, canonicalizes keys, and accepts an equal-time update
  const enc = obj => Buffer.from(JSON.stringify(obj) + '\0').toString('base64')
  const updated = ud0.time + 1
  const ud1 = (await call('/account/userdata', { headers: as, body: { time: updated, version: 3, data: enc({ b: { z: 2, y: 3 }, a: 1 }) } })).json.userdata
  assert.equal(ud1.time, updated); assert.equal(ud1.version, 3)
  assert.deepEqual(decodeUserdata(ud1.data), { a: 1, b: { y: 3, z: 2 } })
  const raw1 = Buffer.from(ud1.data, 'base64').toString('utf8')
  assert.ok(raw1.startsWith('{"a":1,"b":{"y":3,"z":2}}'))
  const ud2 = (await call('/account/userdata', { headers: as, body: { time: updated, version: 3, data: enc({ elder_item_ids: [1, 2], misc: { preferredHomeLevel: 1 } }) } })).json.userdata
  assert.equal(ud2.time, updated); assert.equal(ud2.version, 3)
  const stale = await call('/account/userdata', { headers: as, body: { time: ud0.time, data: enc({ old: true }) } })
  assert.deepEqual(stale.json.userdata, ud2)
  for (const time of [-1, 0.1, 2 ** 32]) {
    assert.equal((await call('/account/userdata', { headers: as, body: { time, data: enc({}) } })).status, 400)
  }
  const back = (await call('/account/userdata', { headers: as, body: { time: 0, version: 3, data: ud0.data } })).json.userdata
  assert.equal(back.time, ud2.time); assert.equal(back.version, ud2.version)
  assert.deepEqual(decodeUserdata(back.data), { elder_item_ids: [1, 2], misc: { preferredHomeLevel: 1 } })
  assert.equal((await call('/account/userdata', { headers: as, body: { time: 10, version: 3, data: '!!!' } })).status, 400)
  assert.equal((await call('/account/userdata', { headers: as, body: { time: 10, version: 3, data: enc([1, 2]) } })).status, 400)

  // achievement stats: initial empty, set merges by type and stamps update, persisted on get
  assert.deepEqual((await call('/account/get_achievement_stats', { headers: as })).json, { achievement_stats: [] })
  const st1 = (await call('/account/set_achievement_stats', { headers: as, body: { achievement_stats: [{ type: 'cape_change_count', value: 1 }, { type: 'highest_flight_altitude', value: 14.5 }] } })).json.achievement_stats
  assert.deepEqual(st1.map(x => [x.type, x.value]), [['cape_change_count', 1], ['highest_flight_altitude', 14.5]])
  assert.ok(st1.every(x => Number.isInteger(x.update) && x.update > 0))
  const st2 = (await call('/account/set_achievement_stats', { headers: as, body: { achievement_stats: [{ type: 'highest_flight_altitude', value: 15.25 }, { type: 'fly_continuously_1_minute_count', value: 1 }] } })).json.achievement_stats
  assert.equal(st2.length, 3); assert.equal(st2.find(x => x.type === 'highest_flight_altitude').value, 15.25)
  const stg = (await call('/account/get_achievement_stats', { headers: as })).json.achievement_stats
  assert.equal(stg.length, 3); assert.equal(stg.find(x => x.type === 'highest_flight_altitude').value, 15.25)
  const later = Date.now() + 60_000, clock = mock.method(Date, 'now', () => later)
  const same = (await call('/account/set_achievement_stats', { headers: as, body: { achievement_stats: stg.map(({ type, value }) => ({ type, value })) } })).json.achievement_stats
  clock.mock.restore()
  assert.deepEqual(same, stg)

  // forge rates: 9 entries, ack only wax and persist
  const fr = (await call('/account/get_forge_rates', { headers: as })).json.forge_rates
  assert.equal(fr.length, 9); assert.equal(fr[0].source_type, 'wax'); assert.equal(fr[0].reset_acknowledged, false)
  const ack = (await call('/account/ack_forge_rate_reset', { headers: as, body: { currency: 'wax' } })).json
  assert.equal(ack.result, 'ok'); assert.equal(ack.update_forge_rates.length, 1); assert.equal(ack.update_forge_rates[0].reset_acknowledged, true)
  const fr2 = (await call('/account/get_forge_rates', { headers: as })).json.forge_rates
  assert.equal(fr2.find(x => x.source_type === 'wax').reset_acknowledged, true)
  assert.equal(fr2.filter(x => x.reset_acknowledged).length, 1)
})

test('magic snapshots stay at 999, while active buffs are session-local', async () => {
  const login = () => webLogin('alice', 'secret12')
  const a = await login()
  const api = async (path, body, session = a.session) =>
    (await call('/account/' + path, { headers: { 'x-session-token': session }, body })).json
  const { get_consumable_defs: items } = await api('consumable/get_consumable_defs')
  const { get_buff_defs: buffs } = await api('buff/get_buff_defs')
  const ids = new Set(buffs.map(x => x.id))
  assert.equal(ids.size, 657)
  assert.equal(new Set(items.map(x => x.id)).size, 627)
  assert.ok(items.every(x => !x.buff_id || ids.has(x.buff_id)))
  const stock = items.map(x => ({ consumable_id: x.id, quantity: 999, cooldown_until: 0 }))
  assert.deepEqual((await api('consumable/get_consumables1')).get_consumables, stock)
  const use = consumable_id => api('consumable/consume_item1', { consumable_id, consumable_count: 999, receiver_uuid: [] })
  const start = Math.floor(Date.now() / 1000)
  const cast = await use(3523870533) // gravity
  assert.equal(cast.consume_item, 'success')
  assert.deepEqual(cast.get_consumables, stock)
  assert.equal(cast.get_buffs.length, 1)
  const [effect] = cast.get_buffs
  assert.equal(effect.buff_id, 1860519737)
  assert.equal(effect.giver_user_id, a.id)
  assert.ok(effect.active_until >= start + 300 && effect.active_until <= Math.floor(Date.now() / 1000) + 300)
  assert.deepEqual((await api('buff/get_buffs1')).get_buffs, cast.get_buffs)
  assert.deepEqual((await api('buff/remove_buff1', { buff_id: effect.buff_id, giver: a.id })).get_buffs, [])
  assert.deepEqual((await use(items.find(x => !x.buff_id).id)).get_buffs, [])
  assert.equal((await use(-1)).consume_item, 'invalid_consumable_def')
  await use(3523870533)
  assert.deepEqual((await api('consumable/get_consumables1')).get_consumables, stock)
  const next = await login()
  assert.deepEqual((await api('buff/get_buffs1', {}, next.session)).get_buffs, [])
  assert.deepEqual((await api('consumable/get_consumables1', {}, next.session)).get_consumables, stock)
  assert.doesNotMatch(readFileSync(process.env.SKY_DATA, 'utf8'), /"(consumable_id|active_until)"/)
})

test('captured service and static shapes', async () => {
  const login = await webLogin('olduser', 'secret12'), as = { 'x-session-token': login.session }
  assert.equal((await call('/account/get_latest_build_version', { method: 'GET' })).json.latest_build_version, 433304)
  const vars = (await call('/account/get_vars', { method: 'GET' })).json.vars
  assert.equal(typeof vars, 'object')
  assert.equal(vars.chat_server_enabled, '1')
  assert.equal(vars.push_notifications_enabled, '1')
  assert.equal(vars.story_space_reroute_override, '')
  for (const [k, v] of Object.entries(vars)) {
    assert.equal(typeof v, 'string', `var ${k} must be a JSON string for 0xf5ac00`)
    assert.ok(Buffer.byteLength(k) <= 31, `var key ${k} exceeds 31 bytes`)
    assert.ok(Buffer.byteLength(v) <= 63, `var value ${k} exceeds 63 bytes`)
  }
  const motd = (await call('/account/get_motd', { method: 'GET' })).json
  assert.equal(motd.motd_version, 433304); assert.ok(Array.isArray(motd.motd_buttons)); assert.ok(motd.motd_timestamp > 0)
  assert.deepEqual((await call('/account/device_capabilities/lookup', { headers: as })).json, { device_capabilities: null })
  assert.deepEqual((await call('/account/support/has_reply', { headers: as })).json, { result: 'ok', has_reply: false })
  assert.deepEqual((await call('/account/get_blocked_friends', { headers: as })).json, { set_blocked_friends: {} })
  const token = (await call('/service/auth/api/v1/token', { headers: as })).json
  assert.equal(token.host, 'live.sky.resources.cdn.thatgamecompany.com'); assert.equal(token.prefix, ''); assert.equal(token.status, 'OK'); assert.notEqual(token.token, login.session); assert.match(token.token, /^[a-f0-9]{32}$/)
  const watch = (await call('/starwatch/auth/api/v1/auth', { headers: as })).json
  assert.notEqual(watch.starwatchSessionId, login.session); assert.notEqual(watch.starwatchSessionId, token.token); assert.equal(watch.isJwt, false); assert.ok(watch.mqtt && watch.settings && watch.acls && watch.serverTime)
  const { collectibles } = (await call('/account/get_collectibles', { headers: as })).json
  const spirits = new Map(collectibles.map(c => [c.id, c]))
  assert.equal(spirits.size, collectibles.length)
  assert.ok(spirits.size <= 256) // client clamp at 0x1517d18
  for (const id of ['flame', 'skykid', 'point', 'darkvoidspace01', 'questap32']) assert.ok(spirits.get(id)?.candle_space, id)
  assert.equal(spirits.get('point').permanent_level, 4)
  assert.equal(spirits.get('point').level, 4)
  const wb = (await call('/account/wing_buffs/get', { headers: as })).json
  assert.equal(wb.result, 'ok'); assert.equal(wb.wing_buffs.length, 399)
  assert.equal(new Set(wb.wing_buffs.map(x => x.name)).size, 399)
  assert.ok(wb.wing_buffs.every(x => typeof x.name === 'string' && !x.name.startsWith('s_') && x.collected === true && x.deposited === false && x.last_conversion === 0 && x.deposit_id === 0))
  assert.deepEqual(Object.keys(wb.wing_buffs[0]).sort(), ['collected', 'deposit_id', 'deposited', 'last_conversion', 'name'])
  assert.deepEqual((await call('/account/get_app_badge_number', { headers: as })).json, { set_app_badge_number: 0 })
  const buffs = (await call('/account/buff/get_buffs1', { headers: as })).json
  assert.deepEqual(buffs.get_buffs, []); assert.match(buffs.get_buffs_sign, /^[0-9a-f]{64}$/)
  const { checkpoints } = (await call('/account/get_checkpoints', { headers: as })).json
  let dayEnd = 0x811c9dc5
  for (const byte of Buffer.from('DayEnd')) dayEnd = Math.imul(dayEnd ^ byte, 0x1000193) >>> 0
  assert.deepEqual(checkpoints, [{ level_id: dayEnd, level_hash: 0, bst_id: 0, states: [], join_only: false, is_furthest: true }])
  assert.deepEqual((await call('/account/get_surveys', { headers: as })).json.surveys[0].id, 'season_32_end')
  assert.deepEqual((await call('/account/get_invites', { headers: as })).json, { invites: [] })
  assert.deepEqual((await call('/account/get_shop', { headers: as })).json, { get_shop: [[]] })
  assert.deepEqual((await call('/account/get_pending_messages', { headers: as })).json, { set_sent_messages: [], set_recvd_messages: [] })
  assert.deepEqual((await call('/account/lootboxes/get', { headers: as })).json, { get_lootboxes: [] })
  assert.deepEqual((await call('/account/get_generic_shops', { headers: as })).json, { generic_shop_defs: [] })
  assert.deepEqual((await call('/account/get_external_friends', { headers: as })).json, { external_account_friends: [] })
  assert.deepEqual((await call('/account/serendipity/get', { headers: as })).json, { serendipity_matches: [] })
  assert.deepEqual((await call('/account/star/get', { headers: as })).json, { get_star_tag_defs: [], star_tag_links: [] })
  assert.deepEqual((await call('/service/relationship/api/v1/free_gifts/get_pending', { headers: as })).json, { set_sent_free_gifts: [], set_recvd_free_gifts: [] })
  assert.deepEqual((await call('/account/get_map_defs', { headers: as })).json, { get_map_defs: [] })
  assert.deepEqual((await call('/account/get_video_defs', { headers: as })).json, { video_defs: [], video_schedule: [] })
  assert.deepEqual((await call('/account/get_radiance_spawn_defs', { headers: as })).json, { radiance_spawn_defs: [] })
  assert.deepEqual((await call('/account/set_device_token', { headers: as, body: {} })).json, {})
  assert.deepEqual((await call('/account/remote_config/upload', { headers: as, body: {} })).json, { result: 'ok' })
  assert.deepEqual((await call('/account/set_joinable', { headers: as, body: { joinable: true } })).json, { joinable: true })
  assert.deepEqual((await call('/account/set_joinable', { headers: as, body: { joinable: false } })).json, { joinable: false })
  assert.equal((await call('/account/get_relationship_abilities', { headers: as })).json.relationship_defs.length, 84)
  const ev = (await call('/account/get_event_schedule', { headers: as })).json.event_schedule
  assert.equal(typeof ev.server_time, 'number'); assert.equal(ev.base_time, 1587366000); assert.ok(ev.valid_until > ev.server_time); assert.deepEqual(ev.events, [])
  const { set_world_quests } = (await call('/account/get_account_world_quests', { headers: as })).json
  for (const id of ['dawn_point', 'ap09_fetch_01', 'ap32_fetch_06_sea']) {
    assert.ok(set_world_quests.some(x => x.world_quest_def_id === id && x.ever_completed), id)
  }
  assert.ok(!set_world_quests.some(x => x.world_quest_def_id === 'prefab_quest_test'))
  const iap = (await call('/account/iaplist', { headers: as })).json
  assert.deepEqual(iap, { iap_list: [], purchased_non_consumables: [], unfulfilled_purchases: [], commerce_gift_count: 0 })
  const shops = (await call('/account/get_spirit_shops', { headers: as })).json
  assert.equal(shops.spirit_shops_version, 433153)
  assert.equal(shops.spirit_shops_total_count, 2502)
  assert.equal(shops.spirit_shops.length, 1000)
  const page = async (o, l) => (await call('/account/get_spirit_shops', { headers: as, body: { o, l } })).json.spirit_shops
  assert.deepEqual(await page(7, 3), shops.spirit_shops.slice(7, 10))
  assert.deepEqual(await page(0, 9999), shops.spirit_shops)
  assert.deepEqual(await page(2502, 1000), [])
  assert.deepEqual((await call('/account/get_event_currency_defs', { headers: as })).json, { event_currency_defs: [] })
  const infr = (await call('/service/infraction/api/v1/get_infractions_status_decorated', { headers: as })).json
  assert.deepEqual(infr, { status: 'OK', access_status: null })
  assert.deepEqual((await call('/service/status/api/v1/get_player_profile', { headers: as })).json, { personality_type: 0 })
  const defs = (await call('/account/quest/get_quest_defs', { headers: as })).json.get_quest_defs
  assert.equal(defs.filter(x => x.category === 'fetch_quest').length, 39)
  assert.ok((await call('/account/trust/get_trust_activity_defs', { headers: as })).json.get_trust_activity_defs.some(x => x.trust_activity === 'player_light'))
  const tiers = (await call('/account/trust/get_trust_tier_defs', { headers: as })).json.get_trust_tier_defs
  assert.ok(tiers.some(x => x.tier_npc === 'questap32' && x.tier === 4))
  assert.equal((await call('/account/trust/get_trust_group_defs', { headers: as })).json.get_trust_group_defs.length, 9)
  assert.deepEqual((await call('/account/get_reward_rotation_defs', { headers: as })).json, { get_reward_rotation_defs: [] })
  assert.deepEqual((await call('/service/relationship/api/v1/get_all_friend_gist', { headers: as })).json, { result: 'success', friends: [] })
  assert.deepEqual((await call('/service/relationship/api/v1/get_follower_count', { headers: as })).json, { count: 0 })
  const pQuest = (await call('/service/quest/api/v1/get_player_quests', { headers: as })).json
  assert.deepEqual(pQuest.collected.map(x => x.quest_name), defs.map(x => x.id))
  assert.ok(pQuest.collected.every(x => x.status === 'collected' && x.previously_completed))
  const body = { quest_names: ['ap09_fetch_01', 'ap28_fetch_10', 'ap32_fetch_06', 'feast_market_01', 'unknown'] }
  const check = (await call('/service/quest/api/v1/check_for_previous_completion', { headers: as, body })).json
  assert.deepEqual(check.results.map(x => x.previously_completed), [true, true, true, false, false])
  const named = (await call('/service/quest/api/v1/get_player_quests_by_name', { headers: as, body })).json
  assert.deepEqual(Object.keys(named.results), ['ap28_fetch_10', 'ap32_fetch_06'])
  assert.deepEqual(named.results.ap32_fetch_06, pQuest.collected.find(x => x.quest_name === 'ap32_fetch_06'))
  assert.equal((await call('/service/quest/api/v1/get_quest_schedule', { headers: as })).json.quest_schedule.length, 8)
  const prev = (await call('/service/quest/api/v1/check_for_previous_completion', { headers: as, body: { quest_names: ['a', 'b'] } })).json
  assert.deepEqual(prev.results, [{ quest_name: 'a', previously_completed: false, completed_today: false }, { quest_name: 'b', previously_completed: false, completed_today: false }])
  assert.deepEqual((await call('/service/quest/api/v1/get_player_quests_by_name', { headers: as, body: {} })).json, { results: {} })
  const trust = (await call('/service/trust/api/v1/get', { headers: as, body: { npcs: ['questap20'] } })).json
  assert.equal(trust.players.length, 0); assert.equal(trust.npcs.length, 1)
  assert.deepEqual(Object.keys(trust.npcs[0]).sort(), ['created_at', 'target_npc', 'tier', 'updated_at', 'xp'])
  assert.equal(trust.npcs[0].target_npc, 'questap20'); assert.equal(trust.npcs[0].tier, 6); assert.equal(trust.npcs[0].xp, 3100)
  const msgs = (await call('/service/message/api/v2/get_all', { headers: as })).json
  assert.deepEqual(msgs, { status: 'OK', messages: [] })
  assert.deepEqual((await call('/service/message/api/v1/get', { headers: as, body: {} })).json, { status: 'OK', update_messages: [] })
  const recv = (await call('/service/message/api/v1/mark_received', { headers: as, body: { messages: [{ id: 'abc' }] } })).json
  assert.equal(recv.status, 'OK'); assert.equal(recv.messages[0].payload.headers.id, 'abc'); assert.ok(recv.messages[0].payload.headers.received_at > 0)
  const seen = (await call('/service/message/api/v1/mark_seen', { headers: as, body: { messages: [{ id: 'abc' }] } })).json
  assert.equal(seen.status, 'OK'); assert.equal(seen.messages[0].payload.headers.id, 'abc'); assert.ok(seen.messages[0].payload.headers.seen_at > 0)
  const pick = (await call('/account/get_level_pickups', { headers: as, body: { level: 1509719447 } })).json
  assert.equal(pick.level, 1509719447); assert.deepEqual(pick.pickups, []); assert.deepEqual(pick.global_pickups, []); assert.ok(Array.isArray(pick.pickup_emitters))
})

test('room hand-off and unknown endpoints', async () => {
  const s = (await webLogin('alice', 'secret12')).session
  const handoff = (await call('/account/join_random_game', { headers: { 'x-session-token': s }, body: {} })).json
  const r = handoff.move_to_game
  assert.equal(r.public_ip, '127.0.0.1'); assert.equal(r.port, 443)
  assert.equal(handoff.uri, '127.0.0.1:443')
  assert.equal(handoff.sig, r.sig); assert.equal(handoff.move_to_prev_game.sig, r.sig)
  assert.match(r.sig, /^[0-9a-f]{64}$/) // the client sscanf's 32 bytes from it and sends them as the room join token
  assert.match(handoff.signature, /^[0-9a-f]{64}$/); assert.equal(handoff.ps_only, false)
  const prev = (await call('/account/find_previous_or_empty', { headers: { 'x-session-token': s }, body: {} })).json
  assert.equal(prev.uri, '127.0.0.1:443'); assert.equal(typeof prev.move_ts, 'number'); assert.equal(prev.platform_filter, 0)
  assert.equal(prev.ps_only, false); assert.match(prev.sig, /^[0-9a-f]{64}$/); assert.match(prev.signature, /^[0-9a-f]{64}$/)
  assert.equal(prev.move_to_game, undefined)
  assert.deepEqual((await call('/account/get_shop', { headers: { 'x-session-token': s } })).json.get_shop, [[]])
  assert.equal((await call('/nope', { method: 'GET' })).status, 404)
})

test('password change / delete revoke sessions and the room token', async () => {
  await admin('POST', 'user', { name: 'erin', password: 'secret12' })
  const e = await webLogin('erin', 'secret12'), es = { 'x-session-token': e.session }
  const sig = async h => (await call('/account/join_random_game', { headers: h, body: {} })).json.move_to_game.sig
  const sig1 = await sig(es)
  assert.equal(await sig(es), sig1) // stable while logged in
  const writer = new BinaryWriter()
  writer.writeUInt32(123)
  writer.writeUInt8(PacketIds.JoinGame)
  writer.writeUInt8(0)
  JoinGamePacket.encode(writer, { uuid: e.id, sessionUuid: e.id, sessionToken: Buffer.from(sig1, 'hex'), levelId: 1 })
  const connect = async () => {
    const ws = new WebSocket(base.replace('http:', 'ws:') + '/room/ws')
    await once(ws, 'open')
    ws.send(record(writer.toBuffer()))
    return ws
  }
  const ws = await connect()
  const closed = once(ws, 'close')
  const [data] = await once(ws, 'message')
  assert.equal(unpack(data, 3)[0][0], PacketIds.EnterGame)
  await admin('POST', 'password', { id: e.id, password: 'another-secret' })
  await closed
  const stale = await connect()
  stale.on('message', () => assert.fail('revoked token received room data'))
  await once(stale, 'close')
  assert.equal((await call('/account/get_currency', { headers: es })).status, 401)
  assert.equal((await call('/account/auth/login', { body: { type: 'Local', user: e.authinfo.user, key: e.authinfo.key } })).status, 403)
  assert.equal((await admin('POST', 'password', { id: e.id, password: 'x'.repeat(129) })).status, 400)
  const e2 = await webLogin('erin', 'another-secret')
  assert.notEqual(await sig({ 'x-session-token': e2.session }), sig1)
})

test('console ids cannot reach Object.prototype', async () => {
  assert.equal((await admin('POST', 'password', { id: 'constructor', password: 'secret12' })).status, 400)
  assert.equal((await admin('POST', 'friend', { a: '__proto__', b: 'constructor' })).status, 400)
})

test('admin rejects non-JSON posts; lockout ignores name case', async () => {
  const auth = { authorization: 'Basic ' + Buffer.from('a:adminpassword').toString('base64') }
  assert.equal((await call('/admin/api/user', { headers: { ...auth, 'content-type': 'text/plain' }, body: { name: 'evil', password: 'secret12' } })).status, 415)
  await admin('POST', 'user', { name: 'Dave', password: 'secret12' })
  for (const n of ['dave', 'DAVE', 'Dave', 'dAve', 'daVe']) assert.equal(await webLogin(n, 'bad'), null)
  assert.equal(await webLogin('dave', 'secret12'), null) // locked even with the right password
})

test('overlapping WebView submissions do not overwrite a code or login ticket', async t => {
  const name = 'overlap', password = 'test-pass'
  await admin('POST', 'user', { name, password })
  const start = async () => {
    const form = await call('/account/auth/sky_signin', { body: { username: name, password } })
    assert.equal(form.status, 302)
    return form.headers.get('location')
  }
  const redirect = path => call(path, { method: 'GET' })
  const finish = signature => call('/account/auth/login', { body: { type: 'Steam', external_credentials: { signature } } })
  const first = await start(), second = await start()
  const a = await redirect(first)
  assert.equal(a.status, 200)
  t.after(() => admin('DELETE', 'user', { id: a.json.id }))
  const b = await redirect(second)
  assert.equal(b.status, 200)
  assert.notEqual(a.json.token, b.json.token)
  const late = await start()
  const results = await Promise.all([finish(a.json.token), finish(b.json.token)])
  assert.deepEqual(results.map(r => r.status).sort(), [200, 401])
  assert.equal((await redirect(late)).status, 401)
  for (const r of [a, b]) assert.equal((await finish(r.json.token)).status, 401)
  const session = results.find(r => r.status === 200).json.session
  assert.equal((await call('/account/get_friends', { headers: { 'x-session-token': session } })).status, 200)
})

test('pending login limit evicts oldest first; password reset clears both stages', async () => {
  const name = 'flowlimit', password = 'test-pass'
  await admin('POST', 'user', { name, password })
  const start = async () => (await call('/account/auth/sky_signin', { body: { username: name, password } })).headers.get('location')
  const redirect = path => call(path, { method: 'GET' })
  const finish = signature => call('/account/auth/login', { body: { type: 12, external_credentials: { signature } } })
  const paths = []
  for (let i = 0; i < 5; i++) paths.push(await start())
  assert.equal((await redirect(paths[0])).status, 401)
  const { id, token } = (await redirect(paths[1])).json
  assert.equal((await redirect(paths[2])).status, 200)
  assert.equal((await finish(token)).status, 200)
  const ticket = (await redirect(await start())).json.token
  const code = await start()
  assert.equal((await admin('POST', 'password', { id, password: 'updated-pass' })).status, 200)
  assert.equal((await finish(ticket)).status, 401)
  assert.equal((await redirect(code)).status, 401)
  await admin('DELETE', 'user', { id })
})

test('a HEAD request cannot consume the WebView redirect code', async () => {
  const name = 'headcheck', password = 'test-pass'
  await admin('POST', 'user', { name, password })
  const form = await call('/account/auth/sky_signin', { body: { username: name, password } })
  const path = form.headers.get('location')
  const head = await call(path, { method: 'HEAD' })
  assert.equal(head.status, 405)
  assert.equal(head.headers.get('allow'), 'GET')
  const r = await call(path, { method: 'GET' })
  assert.equal(r.status, 200)
  await admin('DELETE', 'user', { id: r.json.id })
})

test('only a fresh, unconsumed login can create a session', async () => {
  const name = 'novastar', password = 'test-pass'
  await admin('POST', 'user', { name, password })
  const start = async () => (await call('/account/auth/sky_signin', { body: { username: name, password } })).headers.get('location')
  const redirect = path => call(path, { method: 'GET' })
  const finish = signature => call('/account/auth/login', { body: { type: 12, external_credentials: { signature } } })
  const path = await start()
  const { id, token } = (await redirect(path)).json
  assert.equal((await redirect(path)).status, 401)
  assert.equal((await finish(token)).status, 200)
  assert.equal((await finish(token)).status, 401)
  const next = (await redirect(await start())).json.token
  assert.equal((await admin('POST', 'password', { id: [id], password })).status, 400)
  assert.equal((await admin('POST', 'password', { id, password })).status, 200)
  assert.equal((await finish(next)).status, 401)
  const last = await start()
  await admin('POST', 'password', { id, password: 'another-pass' })
  assert.equal((await redirect(last)).status, 401)
  assert.equal((await admin('DELETE', 'user', { id: [id] })).status, 400)
  assert.equal((await admin('DELETE', 'user', { id })).status, 200)
})

test('invalid request bodies are not interpreted as empty objects', async () => {
  for (const body of ['{', 'null', '[]', '1']) {
    const res = await fetch(base + '/account/get_vars', { method: 'POST', body })
    assert.equal(res.status, 400)
  }
})

test('failed writes do not leak rejected changes into the next save', async () => {
  const path = process.env.SKY_DATA
  renameSync(path, path + '.bak')
  mkdirSync(path)
  try {
    assert.equal((await admin('POST', 'user', { name: 'failed', password: 'test-pass' })).status, 503)
  } finally {
    rmdirSync(path)
    renameSync(path + '.bak', path)
  }
  assert.equal((await admin('POST', 'user', { name: 'saved', password: 'test-pass' })).status, 200)
  const users = Object.values(JSON.parse(readFileSync(path)).users)
  assert.ok(users.some(u => u.name === 'saved'))
  assert.ok(!users.some(u => u.name === 'failed'))
})

test('admin brute force is locked out', async () => {
  const bad = { authorization: 'Basic ' + Buffer.from('a:wrong-password').toString('base64') }
  for (let i = 0; i < 10; i++) assert.equal((await call('/admin/api/state', { method: 'GET', headers: bad })).status, 401)
  assert.equal((await admin('GET', 'state')).status, 429) // locked even with the right password
})
test('one address cannot burn unlimited scrypt on guesses', async () => {
  for (let i = 0; i < 30; i++) await webLogin('nobody' + i, 'whatever')
  assert.equal(await webLogin('alice', 'secret12'), null)
})
test('a malformed request target cannot crash the server', async () => {
  const { connect } = await import('node:net')
  const raw = target => new Promise(resolve => {
    const s = connect(server.address().port, '127.0.0.1', () => s.write(`GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`))
    let out = ''
    s.on('data', d => { out += d }).on('close', () => resolve(out.split('\r\n')[0])).on('error', () => resolve('error'))
  })
  assert.match(await raw('//'), / (400|404) /)
  assert.match(await raw('//x/y'), / (400|404) /)
  assert.equal((await call('/healthz', { method: 'GET' })).status, 200) // still alive
})

test('with SKY_TRUST_PROXY the lockout follows the forwarded address, not the proxy', async () => {
  const attempt = (ip, password) => fetch(base + '/account/auth/sky_signin', { method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': `6.6.6.6, ${ip}` }, // only the last entry is trusted
    body: new URLSearchParams({ username: 'alice', password }) }).then(r => r.status)
  for (let i = 0; i < 5; i++) assert.equal(await attempt('203.0.113.9', 'wrong'), 401)
  assert.equal(await attempt('203.0.113.9', 'secret12'), 401) // that address is locked ...
  assert.equal(await attempt('203.0.113.10', 'secret12'), 302) // ... a different client behind the same proxy is not
})

test('console rejects non-string user names', async () => {
  // own forwarded address: the earlier brute-force test left 127.0.0.1 locked out of the console
  const headers = { authorization: 'Basic ' + Buffer.from('a:adminpassword').toString('base64'), 'x-forwarded-for': '203.0.113.50' }
  assert.equal((await call('/admin/api/user', { headers, body: { name: ['mallory'], password: 'secret12' } })).status, 400)
  assert.equal((await call('/admin/api/friend', { headers, body: { a: ['x'], b: 'x' } })).status, 400)
  assert.ok(!(await call('/admin/api/state', { method: 'GET', headers })).json.users.some(u => u.name === 'mallory'))
})

test('WebSocket: live invitation receipt, resync and session replacement', { timeout: 6000 }, async t => {
  const source = { 'x-forwarded-for': '203.0.113.51' }
  for (const name of ['star1', 'star2']) assert.equal((await admin('POST', 'user', { name, password: 'secret12' }, source)).status, 200)
  const a = await webLogin('star1', 'secret12', source), b = await webLogin('star2', 'secret12', source)
  const endpoint = base.replace('http:', 'ws:') + '/account/ws'
  const headers = { 'x-user-id': a.id, 'x-session-token': a.session }
  const wrong = new WebSocket(endpoint, { headers: { ...headers, 'x-user-id': b.id } })
  const [error] = await once(wrong, 'error')
  assert.match(error.message, /401/)
  const ws = new WebSocket(endpoint, { headers })
  t.after(() => ws.terminate())
  await once(ws, 'open')
  const frames = []
  const updated = new Promise(resolve => ws.on('message', data => {
    const event = JSON.parse(data)
    frames.push(event)
    if (event.type === 'friends_updated') resolve()
  }))
  const token_id = (await call('/account/create_invite', { headers, body: { invite_nickname: 'Sirius' } })).json.invite_token_id
  await call('/account/accept_invite', { headers: { 'x-session-token': b.session }, body: { token_id } })
  await updated
  assert.deepEqual(frames, [{ type: 'accept_invite', token_id, friend_id: b.id, nickname: 'Sirius' }, { type: 'friends_updated' }])
  const refreshed = once(ws, 'message')
  const change = outfit => call('/account/set_outfit', { headers: { 'x-session-token': b.session }, body: { outfit } })
  await change({ body: { id: 9501707 } })
  assert.deepEqual(JSON.parse((await refreshed)[0]), { type: 'friends_updated' })
  await change({ body: { id: 9501707 }, wing: { id: 0 } })
  const closed = once(ws, 'close')
  await webLogin('star1', 'secret12', source)
  assert.equal((await closed)[0], 1008)
  assert.equal(frames.length, 3) // unchanged projected outfit did not resync again
})
test('chat: authenticated HTTP submission and account WS echo scoped by live room', { timeout: 10000 }, async t => {
  const path = '/account/chat/send'
  const url = base.replace('http:', 'ws:')
  const source = { 'x-forwarded-for': '203.0.113.52' }
  const open = async (path, headers) => {
    const ws = new WebSocket(url + path, { headers })
    t.after(() => ws.terminate())
    await once(ws, 'open')
    return ws
  }
  async function player (name, levelId) {
    const password = 'secret12'
    assert.equal((await admin('POST', 'user', { name, password }, source)).status, 200)
    const { id, session } = await webLogin(name, password, source)
    const headers = { 'x-user-id': id, 'x-session-token': session }
    const send = body => call(path, { headers, body })
    const ws = await open('/account/ws', headers)
    const messages = []
    ws.on('message', data => {
      const event = JSON.parse(data)
      if (event.type === 'chat') messages.push(event)
    })
    assert.equal((await send({ msg: 'not joined', ch: 'local' })).json.result, 'invalid')
    const { json: { sig } } = await call('/account/join_random_game', { headers, body: {} })
    const room = await open('/room/ws')
    const writer = new BinaryWriter()
    writer.writeUInt32(123)
    writer.writeUInt8(PacketIds.JoinGame)
    writer.writeUInt8(0)
    JoinGamePacket.encode(writer, { uuid: id, sessionUuid: id, sessionToken: Buffer.from(sig, 'hex'), levelId })
    room.send(record(writer.toBuffer()))
    assert.equal(unpack((await once(room, 'message'))[0], 3)[0][0], PacketIds.EnterGame)
    // A pong follows all earlier frames on this socket. No sleeps for negative checks.
    const drain = async () => {
      ws.ping()
      await once(ws, 'pong')
      return messages.splice(0)
    }
    return { id, headers, send, drain, room }
  }
  const a = await player('chatA', 1), b = await player('chatB', 1), c = await player('chatC', 2)
  const msg = '  你好，🌌！  '
  const body = { msg, ch: 'local', rec: false, lvl: 'other', sender_id: c.id, extra_recipients: [c.id] }
  assert.equal((await call(path, { body })).status, 401)
  for (const bad of [{ msg: ' ' }, { msg: 'x\0y' }, { msg: '\ud800' }, { msg: '星'.repeat(127) }, { ch: 'invalid' }, { ch: 'bench13' }]) {
    assert.equal((await a.send({ ...body, ...bad })).json.result, 'invalid')
  }
  const first = (await a.send(body)).json
  assert.equal(first.result, 'success')
  assert.match(first.msg_id, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/)
  const event = { type: 'chat', sender_id: a.id, ch: 'local', msg, sig: '', result: 'success' }
  assert.deepEqual(await a.drain(), [event])
  assert.deepEqual(await b.drain(), [event])
  assert.deepEqual(await c.drain(), [])

  const reply = { ch: 'bench12', msg: '🌌'.repeat(95) }
  const second = (await b.send(reply)).json
  assert.equal(second.result, 'success')
  assert.notEqual(second.msg_id, first.msg_id)
  assert.deepEqual(await a.drain(), [{ ...event, ...reply, sender_id: b.id }])
  assert.deepEqual(await b.drain(), [{ ...event, ...reply, sender_id: b.id }])
  await a.send({ msg, ch: 'private' })
  assert.deepEqual(await b.drain(), [])
  assert.equal((await admin('POST', 'friend', { a: a.id, b: b.id }, source)).status, 200)
  await a.send({ msg, ch: 'loopback' })
  await a.send({ msg, ch: 'private' })
  assert.deepEqual(await b.drain(), [{ ...event, ch: 'private' }])
  const mute = mute => call('/account/set_friend_mute', { headers: b.headers, body: { friend: a.id, mute } })
  await mute(true)
  await a.send(body)
  assert.deepEqual(await b.drain(), [])
  await mute(false)
  await a.send(body)
  assert.deepEqual(await b.drain(), [event])
  await call('/account/set_friend_block', { headers: b.headers, body: { friend: a.id, blocked: true } })
  await a.send(body)
  assert.deepEqual(await b.drain(), [])
  assert.deepEqual(await c.drain(), [])

  // Same account socket, new room level. Wait until the room has processed the move.
  const move = new BinaryWriter()
  move.writeUInt32(123)
  move.writeUInt8(PacketIds.LevelUpdate)
  move.writeUInt8(0)
  move.writeUInt8(1)
  move.writeBytes(Buffer.alloc(13)) // NetVersion and level status
  move.writeUInt32(2)
  move.writeBytes(Buffer.alloc(65)) // summary and trailing flag
  a.room.send(record(move.toBuffer()))
  a.room.ping()
  await once(a.room, 'pong')
  await a.send({ msg, ch: 'local' })
  assert.deepEqual(await c.drain(), [event])
  assert.deepEqual(await b.drain(), [])
})

test('constellation: HTTP move identifies the live WSS friend and primes the requester across levels', { timeout: 8000 }, async t => {
  const origin = { 'x-forwarded-for': '203.0.113.53' }
  async function player (name, levelId, clientVersion) {
    const password = 'secret12'
    assert.equal((await admin('POST', 'user', { name, password }, origin)).status, 200)
    const { id, session } = await webLogin(name, password, origin)
    const headers = { 'x-user-id': id, 'x-session-token': session }
    const post = async (route, body) => (await call('/account/' + route, { headers, body })).json
    const { sig } = await post('join_random_game', {})
    const ws = new WebSocket(base.replace('http:', 'ws:') + '/room/ws')
    t.after(() => ws.terminate())
    await once(ws, 'open')
    const send = (packet, data) => {
      const w = new BinaryWriter()
      w.writeUInt32(123); w.writeUInt8(packet.id); w.writeUInt8(0)
      packet.encode(w, data)
      ws.send(record(w.toBuffer()))
    }
    send(JoinGamePacket, { uuid: id, sessionUuid: id, sessionToken: Buffer.from(sig, 'hex'),
      levelId, levelHash: 0xfedcba98, serverVersion: 443, clientVersion })
    const [roster] = unpack((await once(ws, 'message'))[0], 3)
    assert.equal(roster[0], PacketIds.EnterGame)
    const netId = roster[roster.length - 37]
    assert.equal(roster.subarray(-36, -20).toString('hex'), id.replaceAll('-', ''))
    send(GameMsgPacket, { key: netId + 10, type: GameMsgType.PlayerStateDelta, payload: rawFrame(Buffer.of(netId, 42), 2) })
    ws.ping(); await once(ws, 'pong')
    return { id, ws, post, sig, netId }
  }
  const a = await player('warpA', 101, 5131), b = await player('warpB', 102, 5131)
  const warp = () => a.post('join_friend_game', { friend_id: b.id, client_version: 666, level: 101 })
  assert.equal((await warp()).is_joinable, false)
  assert.equal((await admin('POST', 'friend', { a: a.id, b: b.id }, origin)).status, 200)
  await b.post('set_friend_warp_blocked', { friend: a.id, warp_blocked: true })
  assert.equal((await warp()).move_to_game, undefined)
  await b.post('set_friend_warp_blocked', { friend: a.id, warp_blocked: false })
  const state = new Promise(resolve => a.ws.on('message', data => {
    for (const frame of unpack(data, 3)) {
      if (frame[0] === PacketIds.GameMsg && frame[3] === GameMsgType.PlayerStateDelta) resolve(frame.subarray(3))
    }
  }))
  const { move_to_game: move, is_joinable } = await warp()
  assert.equal(is_joinable, true)
  assert.equal(move.target_id, b.id)
  assert.equal(move.level, 102); assert.equal(move.level_hash, 0xfedcba98)
  assert.equal(move.client_version, 5131)
  assert.equal(move.sig, a.sig); assert.notEqual(move.sig, b.sig)
  const payload = await state
  assert.equal(payload[1], a.netId + 10)
  assert.deepEqual(new SnapshotReader().read(payload.subarray(3)).data, Buffer.of(b.netId, 2, 0, 0, 0, b.netId, 42))
})

test('admin console serves Material You UI with strict CSP and supports outfit copy/paste restore', async t => {
  const source = { 'x-forwarded-for': '203.0.113.54' }
  const auth = { ...source, authorization: 'Basic ' + Buffer.from('a:adminpassword').toString('base64') }
  const pageRes = await fetch(base + '/admin', { headers: auth })
  assert.equal(pageRes.status, 200)
  const csp = pageRes.headers.get('content-security-policy') || ''
  assert.match(csp, /script-src 'nonce-[^']+'/)
  assert.match(csp, /connect-src 'self' https:\/\/musicdb\.92li\.uk/)
  const html = await pageRes.text()
  assert.ok(html.includes('musicdb.92li.uk'))
  assert.ok(!/<[^>]*\son[a-z]+\s*=/i.test(html.split('<script')[0]))

  for (const name of ['fitSrc', 'fitDst']) assert.equal((await admin('POST', 'user', { name, password: 'secret12' }, source)).status, 200)
  const state1 = (await admin('GET', 'state', undefined, source)).json
  const srcId = state1.users.find(u => u.name === 'fitSrc').id
  const dstId = state1.users.find(u => u.name === 'fitDst').id
  assert.equal(state1.users.find(u => u.id === srcId).hasOutfit, false)

  // Copying unsaved player returns valid defaults with saved=false
  const unsaved = await call('/admin/api/outfit?id=' + srcId, { method: 'GET', headers: auth })
  assert.equal(unsaved.status, 200)
  assert.equal(unsaved.json.saved, false)
  assert.equal(unsaved.json.outfit.body.id, 3691343236)

  // fitSrc saves a custom outfit via client API; admin copies and pastes onto fitDst
  const srcLogin = await webLogin('fitSrc', 'secret12', source)
  const dstLogin = await webLogin('fitDst', 'secret12', source)
  await admin('POST', 'friend', { a: srcId, b: dstId }, source)
  const ws = new WebSocket(base.replace('http:', 'ws:') + '/account/ws', {
    headers: { 'x-user-id': srcId, 'x-session-token': srcLogin.session }
  })
  t.after(() => ws.terminate())
  await once(ws, 'open')

  const customOutfit = {
    body: { id: 9501707, tex: 2, pat: 3, mask: 4, dye: '(red,gold)' },
    hair: { id: 2576690543 },
    face: { id: 1600525874 },
    height: 0.35,
    scale: 1.1,
    voice: 3,
    attitude: 2,
    refreshversion: 7
  }
  assert.equal((await call('/account/set_outfit', { headers: { 'x-session-token': srcLogin.session }, body: { outfit: customOutfit } })).status, 200)

  const copied = await call('/admin/api/outfit?id=' + srcId, { method: 'GET', headers: auth })
  assert.equal(copied.status, 200)
  assert.equal(copied.json.saved, true)
  assert.deepEqual(copied.json.outfit.body, customOutfit.body)
  assert.equal(copied.json.outfit.hair.id, 2576690543)

  // Reject malformed / incomplete / prototype-pollution payloads
  for (const bad of [{}, { body: { id: 9501707 } }, { outfit: 'bad' }, { outfit: { __proto__: { polluted: true } } }]) {
    assert.equal((await admin('POST', 'outfit', { id: dstId, ...bad }, source)).status, 400)
  }
  assert.equal(({}).polluted, undefined)

  // Restore copied outfit onto fitDst wrapped in export envelope; verify WS friends_updated and /account/get_outfit
  const refreshed = once(ws, 'message')
  const restored = await admin('POST', 'outfit', {
    id: dstId,
    outfit: { format: 'sky-outfit-v1', sourceName: 'fitSrc', outfit: copied.json.outfit }
  }, source)
  assert.equal(restored.status, 200)
  assert.equal(restored.json.saved, true)
  assert.deepEqual(JSON.parse((await refreshed)[0]), { type: 'friends_updated' })

  const dstGot = (await call('/account/get_outfit', { headers: { 'x-session-token': dstLogin.session } })).json
  assert.equal(dstGot.result, 'ok')
  assert.deepEqual(dstGot.set_outfit, copied.json.outfit)

  // Reset outfit back to unsaved default
  const reset = await admin('DELETE', 'outfit', { id: dstId }, source)
  assert.equal(reset.status, 200)
  assert.equal(reset.json.saved, false)
  assert.deepEqual((await call('/account/get_outfit', { headers: { 'x-session-token': dstLogin.session } })).json, { result: 'should_sync' })
})

test('admin page: server rack logo, no inline style attributes, console assets are served intact', async () => {
  const res = await fetch(base + '/admin', { headers: { authorization: 'Basic ' + Buffer.from('a:adminpassword').toString('base64'), 'x-forwarded-for': '203.0.113.60' } })
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  const html = await res.text()
  assert.ok(html.includes('aria-label="服务器机架"'))
  assert.ok(!html.includes('<div class="rail-brand"') && !/class="brand-mark"[^>]*>\s*梨/.test(html))
  assert.ok(!/<[a-z][^>]*\sstyle\s*=/i.test(html), 'CSP forbids inline style attributes')
  for (const id of ['bodyDialog', 'heightRange', 'scaleRange', 'bodySaveBtn', 'outfitDialog', 'usersList']) assert.ok(html.includes(`id="${id}"`), id)
  assert.ok(html.includes('/[\\x00-\\x1f\\x7f]/') && html.includes('/\\r?\\n/'), 'script escapes survived')
})

test('admin height/body shape: validated, initializes default outfit when unsynced, refused while the player is online', async t => {
  const source = { 'x-forwarded-for': '203.0.113.77' }, name = 'bodyPlayer'
  assert.equal((await admin('POST', 'user', { name, password: 'secret12' }, source)).status, 200)
  const id = (await admin('GET', 'state', undefined, source)).json.users.find(u => u.name === name).id
  t.after(() => admin('DELETE', 'user', { id }, source))
  const userState = async () => (await admin('GET', 'state', undefined, source)).json.users.find(u => u.id === id)

  assert.equal((await userState()).hasOutfit, false)
  const initial = await admin('POST', 'body', { id, height: 0.75, scale: -0.5 }, source)
  assert.equal(initial.status, 200)
  assert.equal(initial.json.saved, true)
  assert.equal(initial.json.outfit.body.id, 3691343236)
  assert.equal(initial.json.outfit.height, 0.75)
  assert.equal(initial.json.outfit.scale, -0.5)
  assert.deepEqual(await userState(), { ...(await userState()), hasOutfit: true, height: 0.75, scale: -0.5 })
  const login = await webLogin(name, 'secret12', source), headers = { 'x-session-token': login.session }
  assert.deepEqual((await call('/account/get_outfit', { headers })).json, { result: 'ok', set_outfit: initial.json.outfit })
  assert.equal((await call('/account/set_outfit', { headers, body: { outfit: { height: 0.1, scale: 1, refreshversion: 2 } } })).status, 200)
  const before = (await admin('GET', 'outfit?id=' + id, undefined, source)).json.outfit

  const ws = new WebSocket(base.replace('http:', 'ws:') + '/account/ws', { headers: { 'x-user-id': id, 'x-session-token': login.session } })
  t.after(() => ws.terminate())
  await once(ws, 'open')
  assert.equal((await userState()).online, true)
  for (const [method, path, body] of [['POST', 'body', { id, height: 1, scale: 1 }], ['POST', 'outfit', { id, outfit: before }], ['DELETE', 'outfit', { id }]]) {
    const r = await admin(method, path, body, source)
    assert.equal(r.status, 409, `${method} ${path} while online`)
    assert.match(r.json.error, /在线/)
  }
  assert.deepEqual((await admin('GET', 'outfit?id=' + id, undefined, source)).json.outfit, before) // nothing changed
  assert.equal((await admin('GET', 'outfit?id=' + id, undefined, source)).json.online, true)

  ws.close()
  for (let i = 0; i < 50 && (await userState()).online; i++) await new Promise(r => setTimeout(r, 40))
  assert.equal((await userState()).online, false)

  for (const bad of [{ height: '1', scale: 1 }, { height: 3.1, scale: 1 }, { height: -3.1, scale: 1 }, { height: 1, scale: -5.1 }, { height: 1, scale: 3.1 }, { height: null, scale: 1 }, { height: 1 }, { height: 1, scale: [1] }, { height: true, scale: 1 }]) {
    assert.equal((await admin('POST', 'body', { id, ...bad }, source)).status, 400, JSON.stringify(bad))
  }
  assert.equal((await admin('POST', 'outfit', { id, outfit: { ...before, height: 5 } }, source)).status, 400)
  assert.equal((await admin('POST', 'outfit', { id, outfit: { ...before, scale: 'big' } }, source)).status, 400)

  for (const edge of [{ height: -3, scale: -5 }, { height: 3, scale: 3 }]) {
    const r = await admin('POST', 'body', { id, ...edge }, source)
    assert.equal(r.status, 200, JSON.stringify(edge))
    assert.equal(r.json.outfit.height, edge.height)
    assert.equal(r.json.outfit.scale, edge.scale)
  }

  const ok = await admin('POST', 'body', { id, height: -1.25, scale: 0.95 }, source)
  assert.equal(ok.status, 200)
  assert.deepEqual(ok.json.outfit, { ...before, height: -1.25, scale: 0.95 }) // every other field is untouched
  assert.deepEqual((await call('/account/get_outfit', { headers })).json.set_outfit, ok.json.outfit)
  const row = await userState()
  assert.equal(row.height, -1.25); assert.equal(row.scale, 0.95)
  assert.equal((await admin('POST', 'body', { id: 'constructor', height: 1, scale: 1 }, source)).status, 400)
})

test.after(() => server.close())

test('one address cannot hold every room slot with idle sockets', async () => {
  const url = base.replace('http', 'ws') + '/room/ws', sockets = []
  const open = ip => new Promise(resolve => {
    const ws = new WebSocket(url, { headers: { 'x-forwarded-for': ip } })
    sockets.push(ws)
    ws.once('open', () => resolve(true)).on('error', () => resolve(false))
  })
  try {
    for (let i = 0; i < 8; i++) assert.equal(await open('203.0.113.1'), true)
    assert.equal(await open('203.0.113.1'), false)
    assert.equal(await open('203.0.113.2'), true)
  } finally {
    for (const ws of sockets) ws.terminate()
  }
})

test('parallel password guesses cannot outrun the lockout; concurrent creates keep names unique', async () => {
  const name = 'burstUser', password = 'secret12'
  const create = () => admin('POST', 'user', { name, password }, { 'x-forwarded-for': '203.0.113.8' })
  const created = await Promise.all([create(), create()])
  assert.deepEqual(created.map(r => r.status).sort(), [200, 400])
  const extra = { 'x-forwarded-for': '203.0.113.9' }
  const guesses = Array.from({ length: 12 }, (_, i) => webLogin(name, i === 11 ? password : 'wrong-password', extra))
  assert.deepEqual(await Promise.all(guesses), Array(12).fill(null))
  assert.equal(await webLogin(name, password, extra), null)
})
