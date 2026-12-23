import test from 'node:test'
import assert from 'node:assert/strict'
import { radio } from '../radio.js'

const track = { url: 'https://example.org/t.mp3?key=abc', lrc: '[00:02.00]你好' }
function setup () {
  let time = 10000
  const online = new Set(['a', 'b'])
  const r = radio(id => online.has(id), () => time)
  const publish = () => r.publish(track, ['a', 'b', 'c'])
  publish()
  const { id } = r.poll('a', {})
  return { ...r, id, online, publish, advance: ms => { time += ms } }
}

test('all online listeners must prepare the same song; play has one fixed deadline', () => {
  const r = setup(), { id } = r
  r.online.add('c')
  assert.deepEqual(r.poll('c', {}), { cmd: 'idle' })
  assert.deepEqual(r.poll('b', {}), { cmd: 'download', id, ...track })
  assert.throws(r.publish)
  for (let i = 0; i < 3; i++) assert.equal(r.poll('a', { id, state: 'ready' }).cmd, 'wait')
  assert.equal(r.status().ready, 1)
  assert.equal(r.poll('b', { id: 'stale', state: 'ready' }).cmd, 'download')
  r.advance(31000)
  assert.deepEqual(r.poll('b', { id, state: 'ready' }), { cmd: 'play', id, at: 43000, now: 41000 })
  r.advance(300)
  assert.equal(r.poll('a', { id, state: 'ready' }).at, 43000)
  r.advance(8000)
  for (const uid of ['a', 'b']) assert.equal(r.poll(uid, { id, state: 'done' }).cmd, 'idle')
  assert.equal(r.status().phase, '播放结束')
})

test('disconnect shrinks barrier; stop cannot be undone by delayed replies', () => {
  const r = setup(), { id } = r
  r.poll('a', { id, state: 'ready' })
  r.online.delete('b')
  assert.equal(r.poll('a', { id }).cmd, 'play')
  r.stop()
  assert.equal(r.poll('a', { id }).cmd, 'idle')
  r.publish()
  assert.notEqual(r.poll('a', { id, state: 'failed' }).id, id)
  assert.equal(r.status().ready, 0)
  r.leave('a')
  assert.equal(r.status().phase, '听众已离线')
})

test('failure and timeout never promote unprepared listeners', () => {
  const r = setup(), { id } = r
  r.poll('a', { id, state: 'ready' })
  r.poll('b', { id, state: 'failed' })
  assert.equal(r.poll('a', { id }).cmd, 'idle')
  r.publish()
  r.advance(180001)
  assert.equal(r.poll('a', {}).cmd, 'idle')
})

test('validate link, lyrics and audience', () => {
  const r = radio(() => true)
  for (const url of ['file:///tmp', 'http://a', 'https://a:b@example.org/', 'not a url']) {
    assert.throws(() => r.publish({ url }, ['a']))
  }
  assert.throws(() => r.publish({ ...track, lrc: '字'.repeat(17000) }, ['a']))
  assert.throws(() => r.publish(track, []))
  r.publish({ url: track.url }, ['a'])
  assert.equal(r.poll('a', {}).lrc, '')
})

test('failure after playback starts does not interrupt the other listener', () => {
  const r = setup(), { id } = r
  for (const uid of ['a', 'b']) r.poll(uid, { id, state: 'ready' })
  r.advance(3000)
  assert.equal(r.poll('b', { id, state: 'failed' }).cmd, 'idle')
  assert.equal(r.poll('a', { id, state: 'playing' }).cmd, 'play')
  assert.equal(r.status().total, 1)
})

test('optional song metadata is sanitized and shown in status without leaking to poll', () => {
  const r = radio(() => true)
  r.publish({ url: track.url, title: '  7\n\x00  ', artist: '陈奕迅' }, ['a'])
  assert.equal(r.status().title, '7')
  assert.equal(r.status().artist, '陈奕迅')
  const dl = r.poll('a', {})
  assert.deepEqual(Object.keys(dl).sort(), ['cmd', 'id', 'lrc', 'url'])
})
