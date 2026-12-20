// 资源 Worker：下载 + 图片解码都在这里做，主线程只负责把结果上传给 GPU。
import { fetchBuffer, fetchBitmap } from './asset-io.js';

self.onmessage = async ({ data: { id, kind, url, cache } }) => {
  try {
    if (kind === 'bitmap') {
      const bitmap = await fetchBitmap(url, cache);
      self.postMessage({ id, result: bitmap }, [bitmap]);
    } else {
      const buffer = await fetchBuffer(url, cache);
      self.postMessage({ id, result: buffer }, [buffer]);
    }
  } catch (err) {
    self.postMessage({ id, error: String(err?.message ?? err) });
  }
};
