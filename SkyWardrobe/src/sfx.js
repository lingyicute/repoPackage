// 换装音效（游戏原生 FMOD 提取）。第一次用到才创建 Audio，避免页面一打开就下载。
import { assetUrl } from './assets.js';

const STORAGE_KEY = 'sky-wardrobe-muted';
let muted = false;
try { muted = localStorage.getItem(STORAGE_KEY) === '1'; } catch {}

export const isMuted = () => muted;
export function setMuted(on) {
  muted = !!on;
  if (muted) for (const audio of Object.values(cache)) audio.pause();
  try { localStorage.setItem(STORAGE_KEY, muted ? '1' : '0'); } catch {}
  return muted;
}

const cache = {};
export function playSfx(name) {
  if (muted) return;
  const a = (cache[name] ??= Object.assign(new Audio(assetUrl(`sfx/${name}.wav`)), { volume: 0.9, preload: 'auto' }));
  if (a.error) a.load(); // 加载失败的音效不能只靠 play() 重试
  a.currentTime = 0;
  a.play().catch(() => {}); // 浏览器拦截自动播放时忽略
}
