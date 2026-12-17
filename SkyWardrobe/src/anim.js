// 动画播放器。动画数据在构建期已经烘焙成「每帧每骨一个 4x4 矩阵」，
// 播放就是把某一帧 data.set() 进骨骼纹理，没有任何运行时计算。
import * as THREE from 'three';
import { FRAME_RATE } from './config.js';

export class AnimPlayer {
  /** @param {number} slots 骨槽数（骨骼数 + 1 个单位矩阵槽） */
  constructor(slots) {
    this.stride = slots * 16;
    this.data = new Float32Array(this.stride);
    for (let i = 0; i < slots; i++) this.data.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], i * 16);
    // 所有蒙皮部件共用这一张纹理：每骨一行，4 个 RGBA32F 纹素
    this.texture = new THREE.DataTexture(this.data, 4, slots, THREE.RGBAFormat, THREE.FloatType);
    this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
    this.clip = null;
    this.time = 0;
    this.shown = -1;  // 当前已写入骨骼纹理的帧
    this.rest = null; // 站姿帧
    this.onFinish = null;
  }

  /** 摆一个静态姿势 */
  pose(bank, frame) {
    this.data.set(bank.subarray(frame * this.stride, (frame + 1) * this.stride));
    this.texture.needsUpdate = true;
  }

  setRest(bank, frame) {
    this.rest = { bank, frame };
    if (!this.clip) this.pose(bank, frame);
  }

  play(bank, clip) {
    this.clip = { bank, ...clip };
    this.time = 0;
    this.shown = -1;
  }

  get playing() { return !!this.clip; }

  /** @returns {boolean} 是否还在播放（需要继续渲染） */
  update(dt) {
    const c = this.clip;
    if (!c) return false;
    this.time += dt;
    const f = Math.floor(this.time * FRAME_RATE);
    if (f >= c.frames) {
      this.clip = null;
      if (this.rest) this.pose(this.rest.bank, this.rest.frame);
      return true; // 最后一次变化，还要渲染一帧
    }
    if (f !== this.shown) { this.shown = f; this.pose(c.bank, c.start + f); }
    return true;
  }
}
