// 网络读取 + 解码。既能在 Worker 里跑，也能在主线程里跑（不支持 Worker 时回退）。

export async function fetchBuffer(url, cache) {
  const res = await fetch(url, { cache });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.arrayBuffer();
}

/** 图片解码交给浏览器原生解码器。不预乘、不做色彩转换，保证 shader 拿到的就是构建时写进去的 RGBA。 */
export async function fetchBitmap(url, cache) {
  const res = await fetch(url, { cache });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}
