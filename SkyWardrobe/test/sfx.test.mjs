import test from 'node:test';
import assert from 'node:assert/strict';

test('音效加载失败后下次播放重试，正常播放和静音不触发重载', async () => {
  globalThis.document = { baseURI: 'https://example.org/wardrobe/' };
  const sounds = [];
  globalThis.Audio = class {
    plays = 0;
    error = null;
    constructor() { sounds.push(this); }
    load() { this.error = null; this.reloaded = true; }
    async play() { if (this.error) throw this.error; this.plays++; }
    pause() { this.paused = true; }
  };
  const { playSfx, setMuted } = await import('../src/sfx.js');
  setMuted(false);
  playSfx('ObjectSelect');
  playSfx('ObjectSelect');
  const [audio] = sounds;
  assert.equal(sounds.length, 1);
  assert.equal(audio.plays, 2);
  assert.ok(!audio.reloaded);
  audio.error = new Error('offline');
  setMuted(true);
  assert.ok(audio.paused);
  playSfx('ObjectSelect');
  assert.ok(!audio.reloaded);
  setMuted(false);
  playSfx('ObjectSelect');
  assert.equal(audio.plays, 3);
});
