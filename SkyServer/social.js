import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

const definitions = name => JSON.parse(readFileSync(new URL(`./assets/${name}.json`, import.meta.url), 'utf8'))
const relationship_defs = definitions('relationship_defs')
// 0x1ab8310..0x1ab861c: two independent inline arrays of 128 int32 IDs.
// NPC actions, one-shot purchases and transient hints aren't owned unlocks.
const abilities = relationship_defs.filter(a => a.controller === 'player' && a.enabled && a.permanent).map(a => a.id)
if (abilities.length > 128) throw new Error('Player ability list exceeds native capacity')
const { trust_tier_defs, trust_activity_defs } = definitions('player_trust')
const { tier, xp } = trust_tier_defs.at(-1)
const nil = '00000000-0000-0000-0000-000000000000'
const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

// 0xe73b90, type 1: low 59 bits in UUID print order; bit 59 is clear.
export function skyCode (token) {
  let bits = BigInt('0x' + token.replaceAll('-', '').slice(-16)) & ((1n << 59n) - 1n)
  let code = ''
  for (let i = 0; i < 12; i++, bits >>= 5n) code = alphabet[Number(bits & 31n)] + code
  return code
}
const normalize = s => typeof s === 'string' ? s.toLowerCase() : ''
const nickname = s => typeof s === 'string' ? Array.from(s.replaceAll('\0', '').trim()).slice(0, 32).join('') : ''
const raw = body => ({ body })
const ok = data => raw({ result: 'success', ...data })
const fail = (result = 'not_found') => raw({ result })
const active = f => !f.blocked && !f.soft_deleted
const limit = (n, max) => Number.isInteger(n) && n > 0 ? Math.min(n, max) : max
const api = '/service/relationship/api/v1'

export function social ({ db, save, nowSec, outfitOf, levelOf, membersInLevel, room, friendMove, currencyOf, notify = () => {} }) {
  const unjoinable = new Set()
  const resetPresence = id => unjoinable.delete(id)
  const friendsOf = id => Object.keys(db.users[id]?.contacts ?? {})
  const related = (u, id) => typeof id === 'string' && Object.hasOwn(u.contacts, id)
  const outgoing = user => user.invites.map(({ token_id, nickname, created, friend_id }) => ({ token_id, nickname, created, friend_id }))
  const refresh = id => notify(id, { type: 'friends_updated' })
  function presence (id, level_id, show_alert = false) {
    for (const peer of friendsOf(id)) {
      const user = db.users[peer]
      if (!visible(user, id)) continue
      if (level_id == null) notify(peer, { type: 'offline', friend_id: id })
      else notify(peer, { type: 'online', friend_id: id, level_id, show_alert: show_alert && !user.contacts[id].mute,
        nickname: user.contacts[id].nickname || db.users[id].name })
    }
  }
  function connect (a, b, nameA, nameB) {
    if (related(db.users[a], b)) {
      // Pairing again (admin console) undoes an in-game deletion, never a block.
      db.users[a].contacts[b].soft_deleted = db.users[b].contacts[a].soft_deleted = false
      return
    }
    const created = nowSec()
    db.users[a].contacts[b] = { created, nickname: nickname(nameA) }
    db.users[b].contacts[a] = { created, nickname: nickname(nameB) }
  }
  function disconnect (a, b) {
    if (typeof a !== 'string' || !db.users[a] || !related(db.users[a], b)) return
    for (const [user, id] of [[db.users[a], b], [db.users[b], a]]) {
      delete user.contacts[id]
      user.invites = user.invites.filter(i => i.friend_id !== id)
      for (const page of user.pages) page.friends = page.friends.filter(f => f.friend_id !== id)
    }
  }
  function record (user, id) {
    const peer = db.users[id], local = user.contacts[id], remote = peer.contacts[user.id]
    return {
      friend_id: id, nickname: local.nickname || peer.name, player_badge_type: -1, level: tier,
      abilities, hints: [],
      given: 0, recvd: 0, given_wax: local.sent || 0, recvd_wax: remote.sent || 0,
      favorite: !!local.favorite, buffed: false, wax: !!remote.gift, mute: !!local.mute,
      warp_blocked: !!remote.warp_blocked, local_warp_blocked: !!local.warp_blocked,
      blocked: !!(remote.blocked || local.blocked), local_blocked: !!local.blocked, they_blocked: !!remote.blocked,
      soft_deleted: !!(local.soft_deleted || remote.soft_deleted), local_soft_deleted: !!local.soft_deleted, reported: false,
      when_created: local.created, unlinked_star_sku: '', outfit: outfitOf(peer),
      rank: { social: 0, is_shepherd: false, is_beginner: false }
    }
  }
  const list = user => friendsOf(user.id).map(id => record(user, id))
  const visible = (u, id) => {
    if (!related(u, id)) return false
    const a = u.contacts[id], b = db.users[id].contacts[u.id]
    return !a.blocked && !b.blocked && !a.soft_deleted && !b.soft_deleted
  }
  // friends_updated invalidates both the contact and statue caches (0xe2ddc0).
  function refreshStatues (user) {
    for (const id of friendsOf(user.id)) {
      if (visible(user, id)) refresh(id)
    }
  }
  const online = user => friendsOf(user.id).filter(id => visible(user, id)).flatMap(friend_id => {
    const level_id = levelOf(friend_id)
    return level_id == null ? [] : [{ friend_id, level_id }]
  })
  function mutate (user, ids, field, value) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 150 || !ids.every(id => related(user, id))) return fail()
    if (typeof value !== (field === 'nickname' ? 'string' : 'boolean')) return fail('invalid')
    for (const id of ids) {
      user.contacts[id][field] = field === 'nickname' ? nickname(value) : value
      if (field === 'soft_deleted' && value) {
        // Neither side may restore the pair using an outstanding old invitation.
        const before = db.inviteSeq ?? 0
        user.contacts[id].deletedAtInvite = before
      }
    }
    save()
    if (['blocked', 'soft_deleted', 'warp_blocked'].includes(field)) {
      for (const id of new Set(ids)) refresh(id)
    }
    return ok({ update_friends: [...new Set(ids)].map(id => record(user, id)), update_online_friends: online(user) })
  }
  const set = (field, key = field) => ({ user, body }) => mutate(user, [normalize(body.friend)], field, body[key])
  function blocked ({ user, body }) {
    const rows = list(user).filter(f => f.local_blocked)
    if (!rows.length) return raw({ set_blocked_friends: {} })
    const start = Number.isSafeInteger(body.page_offset) && body.page_offset > 0 ? body.page_offset : 0
    const size = limit(body.page_max, 64)
    return raw({ set_blocked_friends: { friends: rows.slice(start, start + size),
      page_next: start + size < rows.length ? start + size : -1, page_prev: start ? Math.max(0, start - size) : -1 } })
  }
  function statues ({ user, body }) {
    const rows = list(user).filter(active), ids = new Set(rows.map(f => f.friend_id))
    const pages = user.pages.map(p => ({ name: p.name, friends: p.friends.filter(f => ids.has(f.friend_id)) }))
    return raw({ set_friend_statues: rows.slice(0, limit(body.max, 150)), constellation_friend_pages: pages })
  }
  function updatePages ({ user, body }) {
    if (!Array.isArray(body.pages) || body.pages.length > 10) return raw({ status: 'error' })
    const pages = []
    for (const page of body.pages) {
      if (!Array.isArray(page?.friends) || page.friends.length > 10) return raw({ status: 'error' })
      const friends = []
      for (const item of page.friends) {
        const friend_id = normalize(item?.friend_id), index = item?.constellation_node_index
        if (!friend_id || friend_id === nil) continue
        if (!visible(user, friend_id) || !Number.isInteger(index) || index < 0 || index > 255) return raw({ status: 'error' })
        friends.push({ friend_id, constellation_node_index: index })
      }
      pages.push({ name: nickname(page.name), friends })
    }
    user.pages = pages
    save()
    return raw({ status: 'OK' })
  }

  // Keep a redeemed row until the sender dismisses it: the open menu polls
  // the row's friend_id (0x26db3d8). Only pending rows can be redeemed.
  function findInvite (match) {
    for (const owner of Object.values(db.users)) {
      const invite = owner.invites.find(match)
      if (invite) return { owner, invite }
    }
    return {}
  }
  function verify ({ body }) {
    const code = normalize(body.code).toUpperCase().replace(/[\s-]/g, '')
    if (code.length !== 12) return fail()
    const { invite } = findInvite(i => skyCode(i.token_id) === code)
    return invite ? raw({ result: 'ok', type: 'i', code: invite.token_id }) : fail()
  }
  function create ({ user, body }) {
    // The native outgoing barn has eight 64-byte slots, not ten.
    if (user.invites.length >= 8) {
      const done = user.invites.findLastIndex(i => i.friend_id !== nil)
      if (done < 0) return raw({ result: 'not_available', invite_token_id: nil, invites: outgoing(user) })
      user.invites.splice(done, 1)
    }
    let token_id, code
    do {
      token_id = randomUUID()
      code = skyCode(token_id)
    } while (findInvite(i => skyCode(i.token_id) === code).invite)
    db.inviteSeq = (db.inviteSeq ?? 0) + 1
    user.invites.unshift({ seq: db.inviteSeq, token_id, nickname: nickname(body.invite_nickname), created: nowSec(), friend_id: nil })
    save()
    return ok({ invite_token_id: token_id, invites: outgoing(user) })
  }
  function remove ({ user, body }) {
    const token = normalize(body.token_id), index = user.invites.findIndex(i => i.token_id === token)
    if (index >= 0) {
      user.invites.splice(index, 1)
      save()
    }
    return raw({ result: index < 0 ? 'not_found' : 'success', invite_token_id: index < 0 ? nil : token,
      invite_deleted: index >= 0, invites: outgoing(user) })
  }
  function redeem ({ user, body }, accept) {
    const token = normalize(body.token_id)
    const { owner, invite } = findInvite(i => i.token_id === token)
    let result = 'success'
    if (!invite) result = 'not_found'
    else if (owner === user) result = 'own_invite'
    else if (invite.friend_id !== nil) result = 'not_available'
    else if (related(user, owner.id)) {
      const a = user.contacts[owner.id], b = owner.contacts[user.id]
      if (a.blocked || b.blocked) result = 'not_available'
      else if (!a.soft_deleted && !b.soft_deleted) result = 'already_friends'
      else if (invite.seq <= Math.max(a.deletedAtInvite ?? 0, b.deletedAtInvite ?? 0)) result = 'not_available'
    }
    const valid = result === 'success'
    const response = { invite_result: result, invite_token_id: invite ? token : nil }
    if (!accept) return raw({ ...response, invite_exists: valid })
    if (!valid) return raw({ ...response, invite_accepted: false, invite_friend_id: nil })
    // Synchronous check + mutation + atomic file replace, no await between them.
    if (related(user, owner.id)) {
      // A new, mutually confirmed invitation can restore a soft-deleted pair.
      // Never let a pre-deletion invitation undo a subsequent deletion.
      for (const [contact, name] of [[user.contacts[owner.id], body.invite_nickname], [owner.contacts[user.id], invite.nickname]]) {
        contact.soft_deleted = false
        contact.nickname = nickname(name) || contact.nickname
      }
    } else connect(owner.id, user.id, invite.nickname, body.invite_nickname)
    invite.friend_id = user.id
    save()
    notify(owner.id, { type: 'accept_invite', token_id: token, friend_id: user.id, nickname: invite.nickname || user.name })
    refresh(owner.id)
    return raw({ ...response, invite_accepted: true, invite_friend_id: owner.id,
      update_friends: [record(user, owner.id)], set_friend_count: friendsOf(user.id).length, update_online_friends: online(user) })
  }

  // The in-world SocialName event uses a qualified UUID, unlike the settings APIs.
  // Only player ability 1 (not the NPC nickname action 11) starts a friendship.
  function giveCandle ({ user, body }) {
    const id = normalize(body.recv_user).replace(/:[a-f0-9]{8}$/, '')
    const ability = relationship_defs.find(a => a.id === body.ability_id && a.controller === 'player' && a.enabled)
    const rejected = raw({ res: 'invalid', result: false })
    if (!ability || id === user.id || !Object.hasOwn(db.users, id)) return rejected
    const level = levelOf(user.id)
    if (level == null || levelOf(id) !== level) return rejected
    if (!related(user, id)) {
      if (ability.id !== 1) return rejected
      connect(user.id, id)
      save()
      refresh(id)
    } else if (!visible(user, id)) return rejected
    return raw({ res: 'success', result: true, currency: currencyOf(), update_friends: [record(user, id)],
      update_online_friends: online(user), set_friend_count: friendsOf(user.id).length })
  }

  function pending ({ user }) {
    const sent = [], received = []
    for (const id of friendsOf(user.id)) {
      if (!visible(user, id)) continue
      const out = user.contacts[id].gift, incoming = db.users[id].contacts[user.id].gift
      if (out) sent.push(out)
      if (incoming) received.push(incoming)
    }
    return raw({ set_sent_free_gifts: sent, set_recvd_free_gifts: received })
  }
  function sendLight ({ user, body }) {
    const id = normalize(body.target)
    if (!visible(user, id)) return fail()
    if (!['gift_heart_wax', 'gift_wax'].includes(body.gift_type)) return fail('invalid')
    const c = user.contacts[id]
    if (c.gift) return ok({ sent_free_gift: c.gift })
    db.giftSeq = (db.giftSeq ?? 0) + 1
    c.gift = { gift_id: db.giftSeq, from_id: user.id, to_id: id, type: body.gift_type, recvd: false, currency_count: 1 }
    c.sent = Math.min(65535, (c.sent || 0) + 1)
    save()
    notify(id, { type: 'gift_message', gift_type: c.gift.type, nickname: db.users[id].contacts[user.id].nickname || user.name })
    return ok({ sent_free_gift: c.gift })
  }
  function claim ({ user, body }) {
    const id = normalize(body.from_id)
    if (!visible(user, id)) return fail()
    const c = db.users[id].contacts[user.id]
    if (!c.gift || c.gift.gift_id !== body.gift_id) return fail()
    delete c.gift
    save()
    return ok({ delete_claimed_free_gift: body.gift_id, update_currency: currencyOf() })
  }
  // run-3 sends text via HTTP, but renders even its own messages from
  // /account/ws (0x183c70c). Never route by lvl, extra_recipients or rec.
  function sendChat ({ user, body: { msg, ch } }) {
    const level = levelOf(user.id)
    if (level == null || typeof ch !== 'string' ||
        !/^(public|private|local|bench(?:[1-9]|1[0-2])|table|chat[1-8]|audiencebroadcast|loopback)$/.test(ch) ||
        typeof msg !== 'string' || !msg.trim() || msg.includes('\0') || !msg.isWellFormed() ||
        Buffer.byteLength(msg) > 380) return fail('invalid') // 0x14d2e88: 0x17d incl. NUL

    const event = { type: 'chat', sender_id: user.id, msg, ch, sig: '', result: 'success' }
    notify(user.id, event)
    if (ch !== 'loopback') {
      for (const id of membersInLevel(level)) {
        if (id === user.id) continue
        // No target UUID in this request. Restrict private to active friends.
        if ((ch === 'private' || related(user, id)) && !visible(user, id)) continue
        if (db.users[id].contacts[user.id]?.mute) continue
        notify(id, event)
      }
    }
    return ok({ msg_id: randomUUID() })
  }
  const routes = {
    '/account/chat/send': sendChat,
    '/account/get_relationship_abilities': () => raw({ relationship_defs }),
    '/account/get_friends': ({ user, body }) => {
      const ids = Array.isArray(body.players) && body.players.length ? new Set(body.players.map(normalize)) : null
      const rows = list(user).filter(f => !ids || ids.has(f.friend_id)).slice(0, 64)
      return raw({ set_friends: rows.length ? rows : null })
    },
    '/account/get_online_friends': ({ user }) => raw({ online_friends: online(user) }),
    '/account/get_blocked_friends': blocked,
    '/account/get_friend_statues': statues,
    '/account/set_friend_name': set('nickname', 'name'),
    '/account/set_friend_favorite': set('favorite'),
    '/account/set_friend_block': set('blocked'),
    '/account/set_friend_mute': set('mute'),
    '/account/set_friend_warp_blocked': set('warp_blocked'),
    '/account/give_candle': giveCandle,
    '/account/set_joinable': ({ user, body }) => {
      if (typeof body.joinable !== 'boolean') return fail('invalid')
      if (body.joinable) resetPresence(user.id)
      else unjoinable.add(user.id)
      return raw({ joinable: body.joinable })
    },
    '/account/join_friend_game': async ctx => {
      const { user } = ctx
      const id = normalize(ctx.body.friend_id)
      const allowed = () => db.users[user.id] === user && visible(user, id) &&
        !unjoinable.has(id) && !db.users[id].contacts[user.id].warp_blocked
      const unavailable = raw({ is_joinable: false, is_dnd: false })
      if (!allowed() || levelOf(id) == null) return unavailable
      const move = await room(ctx, true)
      // Recheck both live players and permission after the await, and on
      // every handoff tick. Keep the caller's sig, not the friend's.
      const destination = friendMove(user.id, id, allowed)
      if (!destination) return unavailable
      return raw({ ...move, move_to_game: { ...move.move_to_game, ...destination }, is_joinable: true, is_dnd: false })
    },
    [`${api}/get_friend_statue`]: ({ user, body }) => {
      const id = normalize(body.friend_id)
      return visible(user, id) ? raw({ friend_statue: record(user, id) }) : fail()
    },
    [`${api}/update_friend_constellation_pages`]: updatePages,
    [`${api}/set_friend_soft_delete`]: set('soft_deleted'),
    [`${api}/batch_set_friend_soft_delete`]: ({ user, body }) => mutate(user, Array.isArray(body.friend_ids) ? body.friend_ids.map(normalize) : body.friend_ids, 'soft_deleted', body.soft_deleted),
    [`${api}/get_soft_deleted_friend_by_id`]: ({ user, body }) => {
      const id = normalize(body.friend_id)
      if (!related(user, id)) return fail()
      const f = record(user, id)
      return ok({ nickname: f.nickname, is_soft_deleted: f.soft_deleted, is_local_soft_deleted: f.local_soft_deleted })
    },
    [`${api}/get_all_friend_gist`]: ({ user }) => ok({ friends: list(user).filter(active).map(({ friend_id, nickname }) => ({ friend_id, nickname, flags: 0 })) }),
    [`${api}/free_gifts/get_pending`]: pending,
    [`${api}/free_gifts/send`]: sendLight,
    [`${api}/free_gifts/claim`]: claim,
    '/account/get_invites': ({ user }) => raw({ invites: outgoing(user) }),
    '/account/code/verify': verify,
    '/account/create_invite': create,
    '/account/delete_invite': remove,
    '/account/check_invite': ctx => redeem(ctx, false),
    '/account/accept_invite': ctx => redeem(ctx, true),
    '/account/trust/get_trust_activity_defs': () => raw({ get_trust_activity_defs: trust_activity_defs })
  }
  function playerTrust (user, players) {
    if (!Array.isArray(players)) return []
    return [...new Set(players.map(normalize))].filter(id => visible(user, id)).map(target_player => {
      const created_at = new Date(user.contacts[target_player].created * 1000).toISOString()
      return { target_player, tier, xp, created_at, updated_at: created_at }
    })
  }
  return { routes, connect, disconnect, friendsOf, presence, refresh, refreshStatues, playerTrust, playerTiers: trust_tier_defs, resetPresence }
}
