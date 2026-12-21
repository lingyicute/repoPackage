import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { writeSkm } from '../tools/lib/skm.mjs';

globalThis.document = { baseURI: 'https://example.org/wardrobe/' };
const { Character } = await import('../src/character.js');
const triangle = writeSkm({
  positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
  indices: Uint32Array.of(0, 1, 2),
});
const item = (id) => ({ id, mesh: `${id}.skm` });
function setup(onChange) {
  const viewer = {
    scene: new Scene(), animatedMaterials: new Set(), setGlow() {},
    draws: 0, invalidate() { this.draws++; },
  };
  globalThis.fetch = async (url) => new Response(url.endsWith('poses.bin') ? new Float32Array(32) : triangle);
  return new Character(viewer, { slots: 1, poses: { url: 'poses.bin' } }, onChange);
}

test('整套重置只为批量脱下刷新一次，并取消空槽的在途请求', async () => {
  const c = setup();
  await c.setOutfit({ neck: item('neck'), wing: item('wing'), feet: item('feet') });
  const pending = c.wear('hat', item('hat'));
  c.viewer.draws = 0;
  assert.ok(await c.setOutfit({}));
  assert.equal(await pending, false);
  assert.deepEqual(c.worn, {});
  assert.equal(c.viewer.draws, 1);
  await c.setOutfit({});
  assert.equal(c.viewer.draws, 1);
});

test('重置期间已穿列表跟随场景变化，迟到的默认部件不覆盖新选择', async () => {
  const updates = [];
  const c = setup((worn) => updates.push(worn));
  const body = item('body'), hair = item('hair'), chosen = item('chosen');
  await c.setOutfit({ body, wing: item('cape') });
  let finish;
  const fetchNow = globalThis.fetch;
  globalThis.fetch = (url) => url.endsWith('/hair.skm')
    ? new Promise((resolve) => { finish = () => resolve(new Response(triangle)); })
    : fetchNow(url);
  const reset = c.setOutfit({ body, hair });
  assert.deepEqual(updates.at(-1), { body });
  assert.ok(await c.wear('hair', chosen));
  assert.deepEqual(updates.at(-1), { body, hair: chosen });
  const count = updates.length;
  finish();
  assert.equal(await reset, false);
  assert.equal(updates.length, count);
  assert.deepEqual(c.worn, updates.at(-1));
});

test('截断的站姿和动作库不进入缓存，后续换装可重试', async () => {
  const { viewer } = setup();
  const fetchNow = globalThis.fetch;
  const calls = { poses: 0, acts: 0 };
  globalThis.fetch = async (url, options) => {
    const kind = /short-(poses|acts)\.bin$/.exec(url)?.[1];
    if (!kind) return fetchNow(url);
    const frames = kind === 'poses' ? 2 : 3;
    calls[kind]++;
    return new Response(new Float32Array(options?.cache === 'reload' ? frames * 16 : 16));
  };
  const c = new Character(viewer, {
    slots: 1, poses: { url: 'short-poses.bin', names: ['a', 'b'] },
    acts: { url: 'short-acts.bin', clips: { a: { start: 0, frames: 1 }, b: { start: 1, frames: 2 } } },
  });
  await assert.rejects(c.poses, /short-poses.bin/);
  assert.equal(c.player.rest, null);
  assert.ok(await c.wear('body', item('retry')));
  assert.equal(c.player.rest.bank.length, 32);
  await assert.rejects(c.warmUp(), /short-acts.bin/);
  assert.equal((await c.warmUp()).length, 48);
  assert.deepEqual(calls, { poses: 2, acts: 2 });
});

test('只重置配饰时保留原身体和发型，取消这些槽位在途的换装', async () => {
  const c = setup();
  const defaults = { body: item('defaultBody'), hair: item('defaultHair') };
  await c.setOutfit({ ...defaults, hat: item('cap') });
  const body = c.parts.get('body').mesh, hair = c.parts.get('hair').mesh;
  const pending = c.wear('hair', item('lateHair'));
  c.viewer.draws = 0;
  assert.ok(await c.setOutfit(defaults));
  assert.equal(await pending, false);
  assert.equal(c.viewer.draws, 1);
  assert.equal(c.parts.get('body').mesh, body);
  assert.equal(c.parts.get('hair').mesh, hair);
  assert.deepEqual(c.worn, defaults);
});

test('网格解析失败后刷新旧副本，刷新断网后仍可重试', async (t) => {
  const { loadGeometry } = await import('../src/assets.js');
  const modes = [];
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    modes.push(options?.cache ?? 'default');
    if (modes.length === 2) throw new Error('offline');
    return new Response(options?.cache === 'reload' ? triangle : 'invalid');
  });
  const url = 'm/retry.12345678.skm';
  await assert.rejects(loadGeometry(url), /SKM/);
  await assert.rejects(loadGeometry(url), /offline/);
  const geo = await loadGeometry(url);
  assert.equal(geo.getAttribute('position').count, 3);
  assert.equal(await loadGeometry(url), geo);
  assert.deepEqual(modes, ['default', 'reload', 'reload']);
});

test('重选当前身体或取消整套换装时重试恢复失败的贴图，不替换网格', async (t) => {
  const { loadTexture, restoreTextures } = await import('../src/assets.js');
  const c = setup();
  const body = { ...item('same'), diffuse: 't/same.webp' };
  globalThis.document.createElement = () => ({});
  globalThis.createImageBitmap = async () => ({ width: 8, height: 8, close() {} });
  assert.ok(await c.wear('body', body));
  const mesh = c.parts.get('body').mesh;
  const tex = await loadTexture(body.diffuse);
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    attempts++;
    if (attempts < 3) throw new Error('offline');
    return new Response('image');
  });
  tex.onUpdate();
  await restoreTextures();
  tex.onUpdate();
  c.cancelWear('body');
  await new Promise(setImmediate);
  assert.equal(attempts, 2);
  c.cancelWear();
  await new Promise(setImmediate);
  assert.equal(attempts, 3);
  assert.equal(tex.image.width, 8);
  assert.ok(tex.onUpdate);
  assert.equal(c.parts.get('body').mesh, mesh);
});
