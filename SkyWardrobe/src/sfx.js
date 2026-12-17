// 换装音效（游戏原生 FMOD 提取）。第一次用到才创建 Audio，避免页面一打开就下载。
import { assetUrl } from './assets.js';

const cache = {};
export function playSfx(name) {
  const a = (cache[name] ??= Object.assign(new Audio(assetUrl(`sfx/${name}.wav`)), { volume: 0.9, preload: 'auto' }));
  a.currentTime = 0;
  a.play().catch(() => {}); // 浏览器拦截自动播放时忽略
}
