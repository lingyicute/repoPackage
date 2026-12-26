// Private Sky 0.35.6 server for a small group of friends.
// One process runs the account API (HTTP/WS), the admin console and the WebSocket game room.
import { radio } from './radio.js'
import { isDeepStrictEqual, promisify } from 'node:util'
import { statueOutfit, validateOutfitInput, parseAdminOutfit, parseBodyShape } from './outfit.js'
import { magic } from './magic.js'
import { createServer } from 'node:http'
import { createServer as createHttps } from 'node:https'
import { readFileSync, writeFileSync, renameSync, rmSync, existsSync, mkdirSync, realpathSync } from 'node:fs'
import { createHash, createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { startRoom } from './room/room.js'
import { isIP } from 'node:net'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { social } from './social.js'
import { adminPage, loginPage } from './pages.js'

const env = process.env
const DATA = env.SKY_DATA || './data/data.json'
function listenPort (name, fallback) {
  const value = env[name] ?? String(fallback)
  if (!/^\d{1,5}$/.test(value) || +value < 1 || +value > 65535) throw new Error(`${name} must be 1–65535`)
  return +value
}
const HTTP_PORT = listenPort('SKY_PORT', 29133)
if (!!env.SKY_TLS_CERT !== !!env.SKY_TLS_KEY) throw new Error('Set SKY_TLS_CERT and SKY_TLS_KEY together')
// Behind a reverse proxy / tunnel every request comes from the proxy's address, so the per-IP lockouts would be shared by
// everybody (one stranger could lock out all players and the console). With SKY_TRUST_PROXY=1 the address the proxy
// appended to X-Forwarded-For (its last entry; earlier ones are client-supplied) is used instead. Only enable it when
// the server is reachable exclusively through such a proxy, otherwise the header can be forged.
const TRUST_PROXY = /^(1|true|yes)$/i.test(env.SKY_TRUST_PROXY || '')
const clientIp = req => {
  const peer = req.socket.remoteAddress
  if (!TRUST_PROXY) return peer
  const last = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()
  return isIP(last) ? last : peer
}
const LOGIN_TYPE = 'Steam' // the only web-login type left in the patched client
const FIXED = { candles: 9999, heart: 520, prestige: 920, wings: 399 } // always served, never stored; `prestige` = 升华蜡烛
// The client's wing count is the number of collected wing buffs, not outfit wing_count. Names starting with "s_" are counted separately as birthbuffs.
const WING_BUFFS = Array.from({ length: FIXED.wings }, (_, i) => ({ name: `w${i}`, collected: true, deposited: false, last_conversion: 0, deposit_id: 0 }))
const DEFAULTS = JSON.parse(readFileSync(new URL('./assets/defaults.json', import.meta.url), 'utf8'))
// Immutable account baseline: no per-player copies of the catalog or thousands of unlocks.
const { levels, worlds, quests, tiers, shops } = JSON.parse(readFileSync(new URL('./assets/progression.json', import.meta.url), 'utf8'))
const owned = new Set(JSON.parse(readFileSync(new URL('./unlocks.json', import.meta.url), 'utf8')))
const spiritIds = new Set(Object.keys(levels))
const completed = new Set(Object.keys(worlds))
for (const { nm, typ, spirit } of shops) {
  spiritIds.add(spirit)
  // Don't complete unrelated holiday quest nodes merely because they have a shop.
  if (typ === 'quest' && !quests.some(q => nm === `quest_${q.id}`)) continue
  owned.add(nm)
  if (typ === 'ap06unlock') completed.add(nm.slice('ap06unlock_'.length))
}
for (const marker of Object.values(worlds)) if (marker.endsWith('_quest_done')) owned.add(marker)
const UNLOCKS = Array.from(owned, name => ({ name, ack: true }))
const COLLECTIBLES = [...DEFAULTS.collectibles]
for (const [id, level] of Object.entries(levels)) {
  if (!COLLECTIBLES.some(c => c.id === id)) COLLECTIBLES.push({ id, used: true, candle_space: true, carrying: false, level, permanent_level: level })
}
const WORLD_QUESTS = Object.keys(worlds).map(world_quest_def_id => ({ world_quest_def_id, ever_completed: true, cooldown_over_time: 0 }))
const collected = new Map(quests.map(({ id }) => [id, { quest_name: id, status: 'collected', previously_completed: true,
  start_time: 0, expiry_time: 0, stats: { init_stats: [], completion_requirements: [], target_values: [], most_recent_stats: [] }, user_data: {} }]))
const questNames = body => (Array.isArray(body.quest_names) ? body.quest_names : []).filter(x => typeof x === 'string').slice(0, 2000)
const maxTrust = new Map()
for (const { tier_npc, tier, xp } of tiers) {
  if (tier > (maxTrust.get(tier_npc)?.tier ?? 0)) maxTrust.set(tier_npc, { tier, xp })
}
const spiritTrust = id => spiritIds.has(id) ? maxTrust.get(id) ?? maxTrust.get('') : { tier: 1, xp: 0 }
// Exact order captured from the official 0.35.6 client's auth response.
const RESOURCES = ['device_capabilities', 'userdata', 'set_friends', 'set_friend_statues', 'online_friends', 'set_rank', 'currency', 'forge_rates',
  'motd', 'outfit_defs', 'achievements', 'achievement_stats', 'relationship_defs', 'questionnaires', 'event_schedule', 'set_world_quests', 'iap_list', 'invite_list',
  'unlocks', 'get_shop', 'spirit_shops', 'collectibles', 'wing_buffs', 'gift_messages', 'set_app_badge_number', 'get_consumable_defs', 'get_consumables',
  'get_buff_defs', 'get_buffs', 'get_lootboxes', 'checkpoints', 'generic_shop_defs', 'external_account_friends', 'serendipity_matches', 'get_star_tag_defs',
  'status_unlocks', 'free_gifts', 'get_map_defs', 'achievement_defs', 'achievement_stats_tracking', 'event_currency_defs', 'infractions', 'get_user_profile',
  'emote_sequences', 'video_defs', 'radiance_spawn_defs', 'messages']
// The default old account: CandleSpace (Home) default, no onboarding, every realm/statue portal open.
// Completed world quests alone do not consume the client-side claim cinematics.
const INTRO_STATUS = JSON.parse(readFileSync(new URL('./assets/intro-status.json', import.meta.url), 'utf8'))
const DEFAULT_STATUS_UNLOCKS = [...INTRO_STATUS, 'OnboardedInMainstreet', 'OnboardedInStorySpace', 'MainstreetFinishedOnboarding', 'FinishedIntro', 'PlayedFlyingIntro', 'LearnedResume',
  'DayStatueForm', 'SunsetStatueForm', 'DuskStatueForm', 'NightStatueForm', 'RainStatueForm', 'StormStatueForm',
  'XXDepositingQueueddawn', 'XXDepositingQueuedprairie', 'XXDepositingQueuedrain', 'XXDepositingQueuedsunset', 'XXDepositingQueueddusk', 'XXDepositingQueuednight']
// The Dawn home button consults furthest progression, not portal unlocks.
// DayEnd = FNV-1a("DayEnd"). No saved spawn point or object state to restore.
const FURTHEST = { level_id: 1190972738, level_hash: 0, bst_id: 0, states: [], join_only: false, is_furthest: true }
const DEFAULT_USERDATA = {
  misc: { submitTutorialEvents: true, preferredHomeLevel: 1, sharedMemoryRecordMode: 255 },
  tutorial: { lastTeleportHomeTime: 2187878272, lastJoinRandomGameTime: 2187878272, forge: 0, menu: 0, shout: 0, shop: 0, buddyReq: 0, dive: 0, breath: 0,
    diveMove: 0, ff: false, editmode: 0, webRemote: 0, memorySpellsViewed: 0, memoryShrinesViewed: 0, spaceSpellsViewed: 0, spaceShrinesViewed: 0 },
  menu: { emote_groups: [{ name: 'Favorites', userEdited: false, emotes: [
    { type: 1, id: 2253933824, level: 1 }, { type: 0, id: 0, level: 0 }, { type: 1, id: 3325034847, level: 1 }, { type: 0, id: 0, level: 0 },
    { type: 1, id: 3536372366, level: 1 }, { type: 0, id: 0, level: 0 }, { type: 0, id: 0, level: 0 }, { type: 0, id: 0, level: 0 }] }],
    friendConstellationPreferred: false, nestWelcomeLevel: 0 },
  achievements: { daily_quests_activated: [false, false, false, false], daily_quests_reward_given: [false, false, false, false] },
  revealedQuestTimes: [0, 0, 0, 0], last_project: 0
}
const sortValue = v => Array.isArray(v) ? v.map(sortValue) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sortValue(v[k])])) : v
const encodeData = v => Buffer.from(JSON.stringify(sortValue(v))).toString('base64')
const DEFAULT_DATA = encodeData(DEFAULT_USERDATA)
const nowSec = () => Math.floor(Date.now() / 1000)

// Each contact belongs to one user. A friendship consists of two directional contacts.
const db = existsSync(DATA) ? JSON.parse(readFileSync(DATA, 'utf8')) : { users: {} }
db.users = Object.assign(Object.create(null), db.users) // no prototype: an id like "constructor" is just a missing user
db.secret ??= env.SKY_SECRET || randomBytes(32).toString('hex')
// Mutations run synchronously. Restore the last committed snapshot on any
// storage failure, so a later successful save cannot commit a rejected edit.
class StorageError extends Error {}
let committed
function save () {
  const tmp = `${DATA}.${randomUUID()}.tmp`
  try {
    const next = JSON.stringify(db)
    // The fsync below stalls the room relay too; clients often resend unchanged data.
    if (next === committed) return
    mkdirSync(dirname(DATA), { recursive: true, mode: 0o700 })
    writeFileSync(tmp, next, { flag: 'wx', mode: 0o600, flush: true })
    renameSync(tmp, DATA)
    committed = next
  } catch (cause) {
    try { rmSync(tmp, { force: true }) } catch {}
    if (!committed) throw cause
    for (const key of Object.keys(db)) delete db[key]
    Object.assign(db, JSON.parse(committed))
    Object.setPrototypeOf(db.users, null)
    throw new StorageError('存档写入失败，请检查磁盘空间和目录权限', { cause })
  }
}
const ensureUser = u => {
  u.when_created ??= nowSec()
  u.status_unlocks ??= DEFAULT_STATUS_UNLOCKS.map(name => ({ name, type: 'level', ack: true, unlocked_at: u.when_created }))
  u.userdata ??= { time: u.when_created, version: 3, data: DEFAULT_DATA }
  u.achievement_stats ??= []
  u.forge_acks ??= {}
  u.contacts ??= {}
  u.invites ??= []
  u.pages ??= []
}
for (const u of Object.values(db.users)) ensureUser(u)
save()
const sessions = new Map() // session token -> user id; in memory, so clients log in again after a restart

const hmac = s => createHmac('sha256', db.secret).update(s).digest('hex')
const roomTokens = new Map()
// scrypt runs on the thread pool: a synchronous hash would stall the room relay.
const scryptAsync = promisify(scrypt)
const hashPw = async (pw, salt = randomBytes(8).toString('hex')) => `${salt}:${(await scryptAsync(pw, salt, 32)).toString('hex')}`
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y) }
const checkPw = async (pw, stored) => { const [salt] = stored.split(':'); return eq(await hashPw(pw, salt), stored) }
// WebView submissions can overlap. Never replace an in-flight ticket just
// because a second form arrived. The first completed login revokes all siblings.
const MAX_PENDING = 4
const pending = new Map() // user id -> outstanding codes and login tickets
function issue (user, use, ttlSec) {
  const now = Date.now(), token = randomBytes(32).toString('hex')
  const entries = (pending.get(user.id) || []).filter(e => e.expires > now)
  if (entries.length >= MAX_PENDING) entries.shift()
  entries.push({ token, use, expires: now + ttlSec * 1000 })
  pending.set(user.id, entries)
  return token
}
function consume (token, use) {
  if (typeof token !== 'string' || token.length !== 64) return null
  for (const [id, entries] of pending) {
    const index = entries.findIndex(e => e.use === use && eq(token, e.token))
    if (index < 0) continue
    const [entry] = entries.splice(index, 1)
    if (!entries.length) pending.delete(id)
    return entry.expires > Date.now() ? db.users[id] : null
  }
  return null
}
// Brute-force guard: `max` failures lock a key for 15 minutes, during which even the right password is refused.
// Player keys include the IP, so a stranger cannot lock a friend out.
const bad = new Map() // key -> {n, t: last failure, until}
const locked = key => (bad.get(key)?.until ?? 0) > Date.now()
const failures = key => { const o = bad.get(key); return o && o.t > Date.now() - 900_000 ? o.n : 0 }
const checking = new Map() // key -> password checks still running
const addChecking = (key, d) => { const n = (checking.get(key) ?? 0) + d; if (n) checking.set(key, n); else checking.delete(key) }
const strike = (key, max) => {
  const now = Date.now(), n = failures(key) + 1
  if (bad.size > 1000) for (const [k, v] of bad) if (v.t < now - 900_000) bad.delete(k) // evict stale entries only, so flooding cannot clear a lock
  bad.set(key, { n, t: now, until: n >= max ? now + 900_000 : 0 })
}
const MAX_PW = 128
const DUMMY = `${'0'.repeat(16)}:${'0'.repeat(64)}` // unknown names cost the same scrypt time as wrong passwords, so timing does not reveal them
const login = async (name, pw, ip) => {
  if (typeof name !== 'string' || name.length > 32 || typeof pw !== 'string') return null
  name = name.toLowerCase()
  const key = `u:${name}@${ip}`, ipKey = 'i:' + ip // hashing is expensive, so each address also has a cap across all names
  if (locked(key) || locked(ipKey) || pw.length > MAX_PW) return null
  // Checks still running may all fail: count them, or a parallel burst would slip past the lockout.
  if (failures(key) + (checking.get(key) ?? 0) >= 5 || failures(ipKey) + (checking.get(ipKey) ?? 0) >= 30) return null
  const u = Object.values(db.users).find(x => x.name.toLowerCase() === name)
  const stored = u?.pass
  let match
  addChecking(key, 1); addChecking(ipKey, 1)
  try {
    match = await checkPw(pw, stored ?? DUMMY)
  } finally {
    addChecking(key, -1); addChecking(ipKey, -1)
  }
  if (!match || !u) {
    strike(key, 5); strike(ipKey, 30)
    return null
  }
  bad.delete(key)
  // The account may have been deleted or its password changed while hashing.
  const current = db.users[u.id]
  return current?.pass === stored ? current : null
}

const outfitOf = u => statueOutfit(u.outfit)
const currencyOf = () => ({ candles: FIXED.candles, heart: FIXED.heart, prestige: FIXED.prestige })
const forgeRates = u => DEFAULTS.forge_rates.map(r => ({ ...r, reset_acknowledged: !!u.forge_acks?.[r.source_type] }))
function loginResponse (u, device) {
  const key = randomBytes(32).toString('hex'), dev = device || randomUUID()
  const token = randomBytes(16).toString('hex') // client wants exactly 32 hex chars
  revoke(u.id)
  sessions.set(token, u.id)
  roomTokens.set(u.id, randomBytes(32).toString('hex'))
  const created = u.when_created || nowSec(), years = Math.max(0, Math.floor((nowSec() - created) / 31536000))
  return { status: 200, body: {
    when_created: created,
    previous_anniversary: years ? created + years * 31536000 : 0,
    next_anniversary: created + (years + 1) * 31536000,
    authinfo: { user: u.id, device: dev, key },
    session: token, resource_list: RESOURCES, external_links: [], player_badge_type: -1 } }
}

// The client parses `sig` with sscanf("%2hhx" x 32) and sends those 32 bytes as the room join token, so it must be 64 hex chars.
const uuidFrom = s => { const h = hmac(s); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}` }

class SessionEnded extends Error {}
async function room (ctx, withMove) {
  // Literal required by the original parser. The adapter never dials it.
  const ip = '127.0.0.1', port = 443
  const ts = nowSec(), target = uuidFrom(`${ip}:${port}`)
  if (sessions.get(ctx.token) !== ctx.user.id || db.users[ctx.user.id] !== ctx.user) throw new SessionEnded()
  const sig = roomTokens.get(ctx.user.id), signature = hmac(`move:${ctx.user.id}:${ts}:${target}`)
  const move = { target_id: target, players: [], public_ip: ip, port, client_version: Number(ctx.body.client_version) || 0, level: 0, level_hash: 0,
    client_changelist: 0, event_id: Number.isSafeInteger(ctx.body.event_id) ? ctx.body.event_id : -1,
    sig, move_ts: ts, platform_filter: 0 }
  const base = { uri: `${ip}:${port}`, move_ts: ts, signature, sig, ps_only: false, platform_filter: 0 }
  // find_previous_or_empty reads the top-level fields (0x1ad65c4); the other join routes read move_to_game / move_to_prev_game.
  return withMove ? { ...base, move_to_game: move, move_to_prev_game: move } : base
}

const ok = body => ({ body: { result: 'success', ...body } })
const raw = body => ({ body })
// This HttpClient path buffers at most 0x63fff bytes per response (see docs/PROTOCOL.md).
// o counts rows, not pages. Never send the full catalog for an omitted or oversized l.
const catalogPage = (rows, { o, l }) => {
  const offset = Number.isSafeInteger(o) && o >= 0 ? o : 0
  const limit = Number.isSafeInteger(l) && l > 0 ? Math.min(l, 1000) : 1000
  return rows.slice(offset, offset + limit)
}
// A live room player is authoritative for presence and level, not an HTTP session.
let levelOf = () => undefined
const broadcast = radio(id => levelOf(id) != null)
const radioKeys = new Map()
setInterval(broadcast.status, 1000).unref()
const { routes: socialRoutes, connect, disconnect, friendsOf, presence, refresh, refreshStatues, playerTrust, playerTiers, resetPresence } = social({
  db, save, nowSec, outfitOf, currencyOf, room, notify, levelOf: id => levelOf(id),
  friendMove: (viewer, friend, allowed) => game.friendMove(viewer, friend, allowed),
  membersInLevel: levelId => game.membersInLevel(levelId)
})
const { routes: magicRoutes, resetMagic } = magic(nowSec, DEFAULTS.buffs_sign)
const ROUTES = {
  ...magicRoutes,
  ...socialRoutes,
  '/account/get_latest_build_version': () => raw({ ...DEFAULTS.latest_build_version }),
  '/account/get_vars': () => raw({ vars: DEFAULTS.vars }),
  '/account/get_motd': () => raw({ ...DEFAULTS.motd, motd_timestamp: nowSec() }),
  '/account/device_capabilities/lookup': () => raw({ device_capabilities: null }),
  '/account/support/has_reply': () => raw({ result: 'ok', has_reply: false }),
  '/starwatch/auth/api/v1/auth': ctx => {
    const t = Date.now()
    return raw({ mqtt: { clientId: '', username: '', password: '', brokerUrl: '' }, settings: { enableEventPublishing: false, blockedEvents: [] },
      acls: { publish: [], subscribe: [] }, ownerId: '', isJwt: false, expiresSeconds: 86400, starwatchSessionId: hmac(`watch:${ctx.token}`).slice(0, 32),
      serverTime: { requestStartMillis: t, requestEndMillis: t } })
  },
  '/service/auth/api/v1/token': ctx => raw({ host: 'live.sky.resources.cdn.thatgamecompany.com', prefix: '', status: 'OK', token: hmac(`resources:${ctx.token}`).slice(0, 32) }),
  '/account/get_outfit': ctx => raw(ctx.user.outfit ? { result: 'ok', set_outfit: statueOutfit(ctx.user.outfit) } : { result: 'should_sync' }),
  '/account/set_outfit': ctx => {
    const o = ctx.body.outfit
    if (!validateOutfitInput(o)) return { status: 400, body: { error: 'bad_request' } }
    const before = statueOutfit(ctx.user.outfit)
    const set_outfit = statueOutfit(o)
    ctx.user.outfit = set_outfit
    save()
    if (!isDeepStrictEqual(before, set_outfit)) refreshStatues(ctx.user)
    return raw({ result: 'ok', set_outfit })
  },
  '/account/get_remote_outfit': ctx => {
    const id = typeof ctx.body.target === 'string' ? ctx.body.target.toLowerCase() : ''
    if (!Object.hasOwn(db.users, id)) return { status: 404, body: { error: 'not_found' } }
    const target = db.users[id]
    const blocked = !!(ctx.user.contacts[id]?.blocked || target.contacts[ctx.user.id]?.blocked)
    return raw({ get_remote_outfit: statueOutfit(blocked ? undefined : target.outfit) })
  },
  '/account/userdata': ctx => {
    const { time = 0, version = 3, data } = ctx.body
    const invalid = { status: 400, body: { error: 'bad_request' } }
    if (![time, version].every(n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff)) return invalid
    if (time > 0) {
      if (typeof data !== 'string' || data.length > 60000) return invalid
      let encoded
      try {
        const bytes = Buffer.from(data, 'base64')
        if (bytes.toString('base64') !== data) return invalid
        const decoded = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\0+$/, ''))
        if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) return invalid
        encoded = encodeData(decoded)
      } catch { return invalid }
      // Equal timestamps are valid: the client may save twice per second.
      if (time >= ctx.user.userdata.time) {
        ctx.user.userdata = { time, version, data: encoded }
        save()
      }
    }
    const u = ctx.user.userdata
    return raw({ userdata: { time: u.time, version: u.version, data: u.data } })
  },
  '/account/get_rank': () => raw({ set_rank: { social: 0, is_shepherd: false, is_beginner: false } }),
  '/account/get_currency': () => raw({ currency: currencyOf() }),
  '/account/add_currency': () => raw({ currency: currencyOf() }), // currency changes are ignored
  '/account/get_forge_rates': ctx => raw({ forge_rates: forgeRates(ctx.user) }),
  '/account/ack_forge_rate_reset': ctx => {
    const cur = typeof ctx.body.currency === 'string' ? ctx.body.currency : ''
    if (DEFAULTS.forge_rates.some(r => r.source_type === cur)) { ctx.user.forge_acks[cur] = true; save() }
    return raw({ result: 'ok', update_forge_rates: forgeRates(ctx.user).filter(r => r.source_type === cur) })
  },
  '/account/get_achievement_stats': ctx => raw({ achievement_stats: ctx.user.achievement_stats || [] }),
  '/account/set_achievement_stats': ctx => {
    const list = ctx.user.achievement_stats ||= [], now = nowSec(), input = Array.isArray(ctx.body.achievement_stats) ? ctx.body.achievement_stats : []
    let changed = false
    for (const item of input.slice(0, 500)) {
      const type = typeof item?.type === 'string' ? item.type.slice(0, 128) : '', value = item?.value
      if (!type || typeof value !== 'number' || !Number.isFinite(value)) continue
      const e = list.find(x => x.type === type)
      // A new stamp alone would cost an fsync, which stalls the room relay.
      if (e) { if (e.value !== value) { e.value = value; e.update = now; changed = true } }
      else if (list.length < 1000) { list.push({ type, value, update: now }); changed = true }
    }
    if (changed) save()
    return raw({ achievement_stats: list })
  },
  '/account/get_event_schedule': () => { const t = nowSec(); return raw({ event_schedule: { server_time: t, valid_until: t + 1800, base_time: 1587366000, events: [] } }) },
  '/account/get_account_world_quests': () => raw({ set_world_quests: WORLD_QUESTS }),
  '/account/iaplist': () => raw({ iap_list: [], purchased_non_consumables: [], unfulfilled_purchases: [], commerce_gift_count: 0 }),
  '/account/get_unlocks': ({ body }) => raw({ unlocks: catalogPage(UNLOCKS, body), unlocks_total_count: UNLOCKS.length }),
  '/account/get_spirit_shops': ({ body }) => raw({ spirit_shops: catalogPage(shops, body), spirit_shops_version: 433153, spirit_shops_total_count: shops.length }),
  '/account/get_collectibles': () => raw({ collectibles: COLLECTIBLES }),
  '/account/wing_buffs/get': () => raw({ result: 'ok', wing_buffs: WING_BUFFS }),
  '/account/get_app_badge_number': () => raw({ set_app_badge_number: 0 }),
  '/account/get_checkpoints': () => raw({ checkpoints: [FURTHEST] }),
  '/service/status/api/v1/get_unlocks': ctx => raw({ status_unlocks: catalogPage(ctx.user.status_unlocks, ctx.body), status_unlocks_total_count: ctx.user.status_unlocks.length }),
  '/service/status/api/v1/add_unlock': ctx => {
    const name = typeof ctx.body.name === 'string' ? ctx.body.name.trim().slice(0, 128) : '', ack = ctx.body.ack === true
    if (!name) return { status: 400, body: { error: 'bad_request' } }
    const list = ctx.user.status_unlocks ||= []
    let item = list.find(x => x.name === name)
    if (!item) {
      if (list.length >= 1000) return { status: 400, body: { error: 'too_many' } }
      list.push(item = { name, type: 'level', ack, unlocked_at: nowSec() }); save()
    } else if (item.ack !== ack) { item.ack = ack; save() }
    return raw({ result: 'ok', update_status_unlocks: [{ name, type: 'level', ack, unlocked_at: 0 }] })
  },
  '/service/status/api/v1/get_player_profile': () => raw({ personality_type: 0 }),
  '/account/get_event_currency_defs': () => raw({ event_currency_defs: [] }),
  '/service/infraction/api/v1/get_infractions_status_decorated': () => raw({ status: 'OK', access_status: null }),
  '/service/message/api/v2/get_all': () => raw({ status: 'OK', messages: [] }),
  '/service/message/api/v1/get': () => raw({ status: 'OK', update_messages: [] }),
  '/service/message/api/v1/mark_received': ctx => {
    const t = nowSec(), ids = Array.isArray(ctx.body.messages) ? ctx.body.messages.slice(0, 256) : []
    return raw({ status: 'OK', messages: ids.filter(m => m && typeof m.id === 'string').map(m => ({ payload: { headers: { id: m.id, received_at: t } } })) })
  },
  '/service/message/api/v1/mark_seen': ctx => {
    const t = nowSec(), ids = Array.isArray(ctx.body.messages) ? ctx.body.messages.slice(0, 256) : []
    return raw({ status: 'OK', messages: ids.filter(m => m && typeof m.id === 'string').map(m => ({ payload: { headers: { id: m.id, seen_at: t } } })) })
  },
  '/account/get_surveys': () => raw({ surveys: DEFAULTS.surveys }),
  // Must be an outer array containing one (possibly empty) inner array: the client's get_shop parser
  // reads the outer array's first element without checking its count, so [] crashes with a null dereference.
  '/account/get_shop': () => raw({ get_shop: [[]] }),
  '/account/get_pending_messages': () => raw({ set_sent_messages: [], set_recvd_messages: [] }),
  '/account/lootboxes/get': () => raw({ get_lootboxes: [] }),
  '/account/get_generic_shops': () => raw({ generic_shop_defs: [] }),
  '/account/get_external_friends': () => raw({ external_account_friends: [] }),
  '/account/serendipity/get': () => raw({ serendipity_matches: [] }),
  '/account/star/get': () => raw({ get_star_tag_defs: [], star_tag_links: [] }),
  '/account/get_map_defs': () => raw({ get_map_defs: [] }),
  '/account/get_video_defs': () => raw({ video_defs: [], video_schedule: [] }),
  '/account/get_radiance_spawn_defs': () => raw({ radiance_spawn_defs: [] }),
  '/account/set_device_token': () => raw({}),
  '/account/get_level_pickups': ctx => raw({ level: Number.isSafeInteger(ctx.body.level) ? ctx.body.level : 0, pickups: [], global_pickups: [], pickup_emitters: [] }),
  '/account/find_previous_or_empty': async ctx => raw(await room(ctx, false)),
  '/account/join_random_game': async ctx => raw(await room(ctx, true)),
  '/account/join_previous_game': async ctx => raw(await room(ctx, true)),
  '/account/serendipity/join': async ctx => raw(await room(ctx, true)),
  '/account/star/join': async ctx => raw(await room(ctx, true)),
  '/account/remote_config/upload': () => raw({ result: 'ok' }),
  '/account/quest/get_quest_defs': () => raw({ get_quest_defs: quests }),
  '/account/trust/get_trust_group_defs': () => raw({ get_trust_group_defs: DEFAULTS.trust_group_defs }),
  '/account/get_reward_rotation_defs': () => raw({ get_reward_rotation_defs: [] }),
  '/service/relationship/api/v1/get_follower_count': () => raw({ count: 0 }),
  '/service/quest/api/v1/get_quest_schedule': () => raw({ quest_schedule: DEFAULTS.quest_schedule }),
  '/service/quest/api/v1/get_player_quests': () => raw({ active: [], canceled: [], collected: [...collected.values()], failed: [], inactive: [], succeeded: [], suspended: [] }),
  '/service/quest/api/v1/check_for_previous_completion': ctx => {
    const names = questNames(ctx.body)
    return raw({ results: names.map(quest_name => ({ quest_name, previously_completed: completed.has(quest_name) || collected.has(quest_name), completed_today: false })) })
  },
  '/service/quest/api/v1/get_player_quests_by_name': ctx => raw({
    results: Object.fromEntries(questNames(ctx.body).filter(id => collected.has(id)).map(id => [id, collected.get(id)]))
  }),
  '/account/trust/get_trust_tier_defs': () => raw({ get_trust_tier_defs: [...tiers, ...playerTiers] }),
  '/service/trust/api/v1/get': ctx => {
    const t = new Date().toISOString(), npcs = (Array.isArray(ctx.body.npcs) ? ctx.body.npcs : []).filter(x => typeof x === 'string').slice(0, 500)
    return raw({ npcs: npcs.map(target_npc => ({ target_npc, ...spiritTrust(target_npc), created_at: t, updated_at: t })), players: playerTrust(ctx.user, ctx.body.players) })
  },
  '/account/get_player_info': ctx => ok({ user: ctx.user.id, id: ctx.user.id, alias: ctx.user.name }),
  '/account/auth/delete': () => ok({}) // accounts are managed from the admin console only
}
const PUBLIC = new Set(['/account/auth/login', '/account/auth/create', '/account/auth/oauth_signin', '/account/auth/oauth_redirect', '/account/auth/sky_signin',
  '/account/get_vars', '/account/get_motd', '/account/get_latest_build_version', '/account/device_capabilities/lookup',
  '/starwatch/auth/api/v1/otp/create', '/starwatch/auth/api/v1/otp/revoke'])

// Accounts are invitation-only and created in the admin console. Never let the client create or resume a Local guest account.
ROUTES['/account/auth/create'] = () => ({ status: 403, body: { result: 'invalid' } })
ROUTES['/account/auth/login'] = ctx => {
  const b = ctx.body
  if (b.type !== LOGIN_TYPE && b.type !== 12 && b.type !== '12') return { status: 403, body: { result: 'invalid' } }
  const u = consume(b.external_credentials?.signature, 'login')
  if (!u) return { status: 401, body: { result: 'invalid' } }
  const response = loginResponse(u, /^[0-9a-f-]{36}$/i.test(b.device) ? b.device : '')
  // Bind a radio-only credential AFTER successful single-use ticket redemption.
  radioKeys.set(createHash('sha256').update('radio:' + b.external_credentials.signature).digest('hex'), u.id)
  return response
}
ROUTES['/account/auth/oauth_signin'] = () => ({ html: loginPage('') })
ROUTES['/account/auth/sky_signin'] = async ctx => {
  const u = await login(ctx.body.username || '', ctx.body.password, ctx.ip)
  if (!u) return { status: 401, html: loginPage('账号或密码不正确（连续错误 5 次将锁定 15 分钟）') }
  return { status: 302, headers: { location: `/account/auth/oauth_redirect?type=${LOGIN_TYPE}&code=${issue(u, 'code', 120)}` }, body: {} }
}
ROUTES['/account/auth/oauth_redirect'] = ctx => { // the client reads this JSON: id, alias, token
  const u = consume(ctx.query.code, 'code')
  return u ? { body: { id: u.id, alias: u.name, token: issue(u, 'login', 600) } } : { status: 401, body: { error: 'invalid_code' } }
}

// Admin console: HTTP Basic auth, one HTML page, JSON API.
const ADMIN_PW = env.SKY_ADMIN_PASSWORD || randomBytes(9).toString('base64url') // random at each start unless set
if (ADMIN_PW.length < 10) throw new Error('SKY_ADMIN_PASSWORD must be at least 10 characters')
const okPw = p => typeof p === 'string' && p.length >= 8 && p.length <= MAX_PW
// Online = standing in the game room, or connected to the account socket (the client keeps it open while it is running).
// Outfit edits are refused for such players: the running client would overwrite them or keep showing stale data.
const isOnline = id => levelOf(id) != null || [...wss.clients].some(ws => ws.uid === id && ws.readyState === ws.OPEN)
class AdminError extends Error { constructor (message, status = 400) { super(message); this.status = status } }
const requireOffline = u => { if (isOnline(u.id)) throw new AdminError(`「${u.name}」当前在线，请等对方下线后再修改装扮、身高或体型`, 409) }
const view = () => ({
  users: Object.values(db.users).map(u => ({
    id: u.id, name: u.name, online: isOnline(u.id),
    hasOutfit: !!u.outfit, height: u.outfit ? statueOutfit(u.outfit).height : null, scale: u.outfit ? statueOutfit(u.outfit).scale : null, friendCount: Object.keys(u.contacts).length, whenCreated: u.when_created
  })),
  friends: Object.keys(db.users).flatMap(a => friendsOf(a).filter(b => a < b).map(b => [a, b]))
})
let kick = () => {} // replaced once the room is up; disconnects a player by uuid
function revoke (id) {
  pending.delete(id)
  roomTokens.delete(id)
  endSession(id)
  kick(id)
}
function requireUser (id) {
  if (typeof id !== 'string' || !db.users[id]) throw new Error('请选择有效的账号')
}
const ADMIN = {
  'GET /admin/api/radio': broadcast.status,
  'POST /admin/api/radio': body => broadcast.publish(body, Object.keys(db.users)),
  'DELETE /admin/api/radio': () => broadcast.stop(),
  'GET /admin/api/state': () => view(),
  'GET /admin/api/outfit': (_b, q) => {
    requireUser(q.id)
    const u = db.users[q.id]
    return { id: u.id, name: u.name, saved: !!u.outfit, online: isOnline(u.id), outfit: statueOutfit(u.outfit) }
  },
  'POST /admin/api/outfit': b => {
    requireUser(b.id)
    const parsed = parseAdminOutfit(b.outfit ?? b)
    if (!parsed) throw new Error('无效的装扮定义：需要包含完整 10 槽位的合法装扮 JSON，且身高须在 -3 ~ 3 之间、体型须在 -5 ~ 3 之间')
    const u = db.users[b.id]
    requireOffline(u)
    const before = statueOutfit(u.outfit)
    const after = statueOutfit(parsed)
    u.outfit = after
    if (!isDeepStrictEqual(before, after)) refreshStatues(u)
    return { id: u.id, name: u.name, saved: true, online: false, outfit: after }
  },
  // Height and body shape only. When the player has not synced an outfit yet, initialize with default slots.
  'POST /admin/api/body': b => {
    requireUser(b.id)
    const shape = parseBodyShape(b)
    if (!shape) throw new Error('身高须在 -3 ~ 3 之间，体型须在 -5 ~ 3 之间')
    const u = db.users[b.id]
    requireOffline(u)
    const before = statueOutfit(u.outfit)
    const after = statueOutfit({ ...before, ...shape })
    u.outfit = after
    if (!isDeepStrictEqual(before, after)) refreshStatues(u)
    return { id: u.id, name: u.name, saved: true, online: false, outfit: after }
  },
  'DELETE /admin/api/outfit': b => {
    requireUser(b.id)
    const u = db.users[b.id]
    requireOffline(u)
    const before = statueOutfit(u.outfit)
    delete u.outfit
    const after = statueOutfit(undefined)
    if (!isDeepStrictEqual(before, after)) refreshStatues(u)
    return { id: u.id, name: u.name, saved: false, online: false, outfit: after }
  },
  'POST /admin/api/user': async b => {
    if (typeof b.name !== 'string' || !/^[\w.-]{3,32}$/.test(b.name) || !okPw(b.password)) throw new Error('用户名 3-32 位字母数字_.-；密码 8-128 位')
    const pass = await hashPw(b.password)
    // Checked after hashing, so concurrent requests cannot both take the name.
    if (Object.values(db.users).some(u => u.name.toLowerCase() === b.name.toLowerCase())) throw new Error('用户名已存在')
    const id = randomUUID(); db.users[id] = { id, name: b.name, pass, when_created: nowSec() }; ensureUser(db.users[id])
  },
  'POST /admin/api/password': async b => {
    requireUser(b.id)
    if (!okPw(b.password)) throw new Error('参数错误（密码 8-128 位）')
    const pass = await hashPw(b.password)
    requireUser(b.id)
    db.users[b.id].pass = pass
    revoke(b.id)
  },
  'DELETE /admin/api/user': b => { requireUser(b.id); revoke(b.id); for (const other of friendsOf(b.id)) { disconnect(b.id, other); refresh(other) } delete db.users[b.id] },
  'POST /admin/api/friend': b => { if (typeof b.a !== 'string' || typeof b.b !== 'string' || b.a === b.b || !db.users[b.a] || !db.users[b.b]) throw new Error('参数错误'); connect(b.a, b.b); refresh(b.a); refresh(b.b) },
  'DELETE /admin/api/friend': b => { requireUser(b.a); requireUser(b.b); disconnect(b.a, b.b); refresh(b.a); refresh(b.b) }
}

const send = (res, status, body, type = 'application/json', headers = {}) => { res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', ...headers }); res.end(type === 'application/json' ? JSON.stringify(body) : body) }
const MAX_BODY_BYTES = 64 * 1024
const readBody = req => new Promise(resolve => {
  let raw = '', size = 0, tooLarge = false
  req.setEncoding('utf8')
  req.on('data', c => {
    if (tooLarge) return
    size += Buffer.byteLength(c)
    if (size > MAX_BODY_BYTES) { tooLarge = true; raw = ''; return }
    raw += c
  })
  req.on('end', () => {
    if (tooLarge) return resolve(null)
    try {
      const form = String(req.headers['content-type']).split(';')[0].trim().toLowerCase() === 'application/x-www-form-urlencoded'
      const data = form ? Object.fromEntries(new URLSearchParams(raw)) : JSON.parse(raw || '{}')
      resolve(data && typeof data === 'object' && !Array.isArray(data) ? data : undefined)
    } catch { resolve(undefined) }
  })
  req.on('error', () => resolve(undefined))
})

// A request target such as `//` makes `new URL(target, base)` throw, and that exception used to escape the handler and take the
// whole process down (remote, unauthenticated). Origin-form targets are resolved against a fixed fake origin instead, so the
// first path segment can never be read as a host.
const parseUrl = target => {
  try { return new URL(String(target).startsWith('/') ? 'http://x' + target : target, 'http://x') } catch { return null }
}

async function handle (req, res) {
  const url = parseUrl(req.url)
  if (!url) return send(res, 400, { error: 'bad_request' })
  const path = url.pathname, ip = clientIp(req)
  try {
    if (path.startsWith('/room/')) return res.writeHead(404).end()
    // HEAD must not silently redeem a single-use code and discard the JSON.
    if (path === '/account/auth/oauth_redirect' && req.method !== 'GET') {
      return send(res, 405, { error: 'method_not_allowed' }, 'application/json', { allow: 'GET' })
    }
    if (path === '/healthz') return send(res, 200, { ok: true })
    if (path.startsWith('/admin')) {
      const [, pw = ''] = Buffer.from((req.headers.authorization || '').slice(6), 'base64').toString().split(/:(.*)/s)
      const key = 'a:' + ip
      if (locked(key)) return send(res, 429, 'too many failures, try later', 'text/plain')
      if (!eq(pw, ADMIN_PW)) { if (pw) strike(key, 10); return send(res, 401, 'login required', 'text/plain', { 'www-authenticate': 'Basic realm="sky admin"' }) }
      bad.delete(key)
      if (path === '/admin') {
        const nonce = randomBytes(16).toString('base64')
        const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self' https://musicdb.92li.uk; img-src 'self' https://musicdb.92li.uk data:; media-src https://musicdb.92li.uk; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`
        return send(res, 200, adminPage(nonce), 'text/html', { 'content-security-policy': csp })
      }
      const fn = ADMIN[`${req.method} ${path}`]
      if (!fn) return send(res, 404, { error: 'not_found' })
      if (req.method !== 'GET' && String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/json') return send(res, 415, { error: 'json_only' }) // cross-site forms cannot send this content type
      const body = req.method === 'GET' ? {} : await readBody(req)
      if (body === null) return send(res, 413, { error: 'body_too_large' })
      if (!body) return send(res, 400, { error: 'bad_request' })
      let out
      try { out = await fn(body, Object.fromEntries(url.searchParams)) } catch (e) { return send(res, e instanceof AdminError ? e.status : 400, { error: e.message }) }
      if (req.method !== 'GET' && path !== '/admin/api/radio') save()
      return send(res, 200, out ?? { ok: true })
    }
    const body = req.method === 'GET' ? {} : await readBody(req)
    if (body === null) return send(res, 413, { error: 'body_too_large' })
    if (!body) return send(res, 400, { error: 'bad_request' })
    if (path === '/radio/poll') {
      const uid = radioKeys.get(req.headers['x-radio-key'])
      if (!uid || req.method !== 'POST') return send(res, 401, { error: 'unauthorized' })
      return send(res, 200, broadcast.poll(uid, body))
    }
    const h = req.headers, bearer = (h.authorization || '').startsWith('Bearer ') ? h.authorization.slice(7) : ''
    const token = h['x-session-token'] || h.session || bearer || body.session || ''
    const user = db.users[sessions.get(token)]
    const known = ROUTES[path]
    if (!known && !/^\/(account|service|starwatch)\//.test(path)) return send(res, 404, { error: 'unknown_endpoint' })
    if (!PUBLIC.has(path) && !user) return send(res, 401, { error: 'unauthorized' })
    // Endpoints the client knows but this server does not implement: get_* returns an empty list, anything else plain success.
    const last = path.split('/').pop()
    const out = known ? await known({ body, query: Object.fromEntries(url.searchParams), user, token, ip }) : ok(last.startsWith('get') ? { [last]: [] } : {})
    if (out.html) return send(res, out.status || 200, out.html, 'text/html')
    return send(res, out.status || 200, out.body ?? {}, 'application/json', out.headers)
  } catch (e) {
    if (e instanceof SessionEnded) return send(res, 401, { error: 'unauthorized' })
    if (e instanceof StorageError) return send(res, 503, { error: e.message })
    console.error(path, e)
    if (res.headersSent) res.destroy()
    else send(res, 500, { error: 'internal_error' })
  }
}

const tls = env.SKY_TLS_CERT && env.SKY_TLS_KEY && { cert: readFileSync(env.SKY_TLS_CERT), key: readFileSync(env.SKY_TLS_KEY) }
const server = tls ? createHttps(tls, handle) : createServer(handle)
// A tunnel or proxy reuses idle upstream connections for much longer than Node's 5 s default, and a request sent on a connection
// Node just closed fails with a reset. Stay open longer than any common proxy idle timeout.
server.keepAliveTimeout = 75_000
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 })
function endSession (id) {
  for (const [key, uid] of radioKeys) if (uid === id) radioKeys.delete(key)
  broadcast.leave(id)
  resetMagic(id)
  resetPresence(id)
  for (const [token, uid] of sessions) if (uid === id) sessions.delete(token)
  for (const ws of wss.clients) if (ws.uid === id) ws.close(1008, 'Session ended')
}
function notify (id, event) {
  for (const ws of wss.clients) {
    if (ws.uid !== id || ws.readyState !== ws.OPEN) continue
    if (ws.bufferedAmount > 65536) ws.terminate()
    else ws.send(JSON.stringify(event))
  }
}
server.on('upgrade', (req, sock, head) => {
  sock.on('error', () => {})
  const ip = clientIp(req)
  if (req.url === '/room/ws') return game.upgrade(req, sock, head, ip)
  if (parseUrl(req.url)?.pathname !== '/account/ws' || wss.clients.size >= 64 || [...wss.clients].filter(w => w.ip === ip).length >= 8) return sock.destroy()
  // Native handshake (0xf90128): bind the socket to the authenticated account only.
  const uid = sessions.get(req.headers['x-session-token'])
  if (!uid || uid !== req.headers['x-user-id']) return sock.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
  wss.handleUpgrade(req, sock, head, ws => {
    ws.uid = uid
    ws.ip = ip
    ws.alive = true
    ws.on('error', () => {}).on('pong', () => { ws.alive = true }).on('message', d => {
      try { if (JSON.parse(d).type === 'ping') ws.send('{"type":"pong"}') } catch {}
    })
  })
})
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) ws.terminate(); else { ws.alive = false; ws.ping() } } }, 30_000).unref()

// Compare real file paths: the old `argv[1] === new URL(import.meta.url).pathname` is false when the path contains a space or
// other percent-encoded character (or on Windows), and the server then silently did nothing.
const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)) } catch { return false } })()
const game = startRoom({
  presence,
  allow: (id, tok) => roomTokens.has(id) && eq(tok.toString('hex'), roomTokens.get(id))
})
;({ kick, levelOf } = game)
server.once('close', game.stop)
if (isMain) {
  const port = HTTP_PORT
  server.listen(port, () => console.log(`account+console+room on :${port}  admin password: ${env.SKY_ADMIN_PASSWORD ? '(from SKY_ADMIN_PASSWORD)' : ADMIN_PW}`))
}
export { server }
