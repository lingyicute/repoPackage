import { randomUUID } from 'node:crypto'

// One in-memory show. Never fetch an admin-supplied URL on the server.
export function radio (online, clock = Date.now) {
  let show, reason = '空闲'
  function stop (message = '已停止') {
    show = null
    reason = message
  }
  function update () {
    if (!show) return
    const { audience, deadline } = show
    for (const id of audience.keys()) if (!online(id)) audience.delete(id)
    if (!audience.size) return stop('听众已离线')
    if (clock() >= deadline) return stop('超时，已取消')
    const states = [...audience.values()]
    if (!show.at && states.every(s => s === 'ready')) {
      show.at = clock() + 2000
      show.deadline = show.at + 60 * 60_000
    }
    if (states.every(s => s === 'done')) stop('播放结束')
  }
  function status () {
    update()
    if (!show) return { phase: reason }
    const states = [...show.audience.values()]
    const phase = !show.at ? '等待下载' : clock() < show.at ? '等待起播' : '播放中'
    return { phase, total: states.length,
      ready: states.filter(s => s !== 'waiting').length, done: states.filter(s => s === 'done').length }
  }
  function publish ({ url, lrc = '' }, ids) {
    update()
    if (show) throw new Error('请先停止当前广播')
    if (typeof url !== 'string' || url.length > 4096 || !URL.canParse(url) || !/^https:\/\//i.test(url) || /[\s\\]/.test(url)) throw new Error('请填写 HTTPS 歌曲直链')
    const src = new URL(url)
    if (src.username || src.password || src.hash) throw new Error('直链不能包含账号、密码或锚点')
    if (typeof lrc !== 'string' || Buffer.byteLength(lrc) > 48 * 1024) throw new Error('请上传不超过 48 KiB 的 UTF-8 LRC')
    const audience = new Map(ids.filter(online).map(id => [id, 'waiting']))
    if (!audience.size) throw new Error('没有在线玩家')
    show = { id: randomUUID(), url: src.href, lrc, audience, deadline: clock() + 180_000 }
    return status()
  }
  function poll (uid, { id, state }) {
    update()
    const idle = { cmd: 'idle' }
    if (!show || !show.audience.has(uid)) return idle
    const current = show.audience.get(uid)
    if (current === 'done') return idle
    if (id !== show.id) {
      if (show.at) return idle
      return { cmd: 'download', id: show.id, url: show.url, lrc: show.lrc }
    }
    if (state === 'failed') {
      if (show.at && clock() >= show.at) leave(uid)
      else stop('下载或准备失败，已取消')
      return idle
    }
    if (state === 'done' && show.at && clock() >= show.at) {
      show.audience.set(uid, 'done')
      update()
      return idle
    }
    if (!show.at && state === 'ready') {
      show.audience.set(uid, 'ready')
      update()
    }
    if (!show) return idle
    return show.at ? { cmd: 'play', id, at: show.at, now: clock() } : { cmd: 'wait', id }
  }
  function leave (uid) {
    show?.audience.delete(uid)
    update()
  }
  return { publish, poll, status, stop, leave }
}
