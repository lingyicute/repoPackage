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
