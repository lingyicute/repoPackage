import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { baseURI: 'https://example.org/wardrobe/', createElement: () => ({}) };
const { loadTexture, restoreTextures, retryTexture } = await import('../src/assets.js');

test('贴图解码失败后刷新缓存，断网后仍能重试，成功后恢复普通读取', async () => {
  const modes = [];
  globalThis.fetch = async (_, { cache } = {}) => {
    modes.push(cache);
    if (modes.length === 2) throw new Error('offline');
    return new Response('image');
  };
  globalThis.createImageBitmap = async () => {
    if (modes.length === 1 || modes.length === 4) throw new Error('decode');
    return { width: 8, height: 8, close() {} };
  };
  const url = 't/cape.12345678.webp';
  await assert.rejects(loadTexture(url), /decode/);
  await assert.rejects(loadTexture(url), /offline/);
  const pending = loadTexture(url);
  assert.equal(loadTexture(url), pending);
  const tex = await pending;
  tex.onUpdate();
  let draws = 0;
  await restoreTextures(() => draws++);
  tex.onUpdate(); // 占位图已上传
  await retryTexture(url);
  assert.equal(draws, 1);
  assert.equal(await loadTexture(url), tex);
  assert.deepEqual(modes, ['default', 'reload', 'reload', 'default', 'reload']);
});

test('Worker 中断后主线程沿用贴图重试的缓存策略', async () => {
  const modes = [];
  globalThis.Worker = class {
    postMessage({ id, cache }) {
      modes.push(cache);
      if (modes.length === 1) this.onmessage({ data: { id, error: 'decode' } });
      else this.onerror();
    }
  };
  globalThis.fetch = async (_, { cache } = {}) => { modes.push(cache); return new Response('image'); };
  globalThis.createImageBitmap = async () => ({ width: 8, height: 8 });
  const assets = await import('../src/assets.js?worker');
  const url = 't/hat.12345678.png';
  await assert.rejects(assets.loadTexture(url), /decode/);
  await assets.loadTexture(url);
  assert.deepEqual(modes, ['default', 'reload', 'reload']);
});
