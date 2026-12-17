// 角色：按槽位管理已穿戴的部件，负责加载、复用、摆放和换装动画。
import * as THREE from 'three';
import { loadGeometry, retainGeometry, releaseGeometry, loadBank } from './assets.js';
import { getMaterial } from './materials.js';
import { AnimPlayer } from './anim.js';
import { MODEL_SCALE, SLOT_ORDER } from './config.js';

export class Character {
  constructor(viewer, animInfo) {
    this.viewer = viewer;
    this.animInfo = animInfo;
    this.group = new THREE.Group();
    this.group.scale.setScalar(MODEL_SCALE);
    this.group.rotation.y = Math.PI;
    viewer.scene.add(this.group);

    this.player = new AnimPlayer(animInfo.slots);
    this.parts = new Map();        // slot → { item, mesh, geoUrl }
    this.tokens = {};              // slot → 最新的换装请求号，用来丢弃过期结果
    this.restFrame = Math.random() < 0.5 ? 0 : 1; // 站姿：两个换斗篷动作的最后一帧，随机取一
    this.poses = loadBank(animInfo.poses.url).then((bank) => this.player.setRest(bank, this.restFrame));
    this.acts = null;

    viewer.tick = (dt) => this.player.update(dt);
  }

  get worn() {
    return Object.fromEntries([...this.parts].map(([slot, p]) => [slot, p.item]));
  }

  /** 预加载换装动作（一个 1 MB 左右的文件），空闲时调用 */
  warmUp() { this.acts ??= loadBank(this.animInfo.acts.url); }

  /**
   * 穿上 / 脱下一个槽位。先把新部件完整构建好，再替换旧的；
   * 加载失败时旧部件保持不动。
   */
  async wear(slot, item) {
    const token = (this.tokens[slot] = (this.tokens[slot] ?? 0) + 1);
    if (!item || item.none) { this.#unmount(slot); this.#refresh(); return; }

    const skinned = !!item.skinned;
    let geo, mat;
    try {
      [geo, mat] = await Promise.all([
        loadGeometry(item.mesh),
        getMaterial(item, skinned, this.player.texture),
        this.poses, // 蒙皮部件需要先有姿势，否则会闪一下 T-pose
      ]);
    } catch (err) {
      console.warn('部件加载失败，保留旧部件:', slot, item.id, err);
      return;
    }
    if (token !== this.tokens[slot]) return;

    retainGeometry(item.mesh);
    this.#unmount(slot);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = slot;
    mesh.frustumCulled = false; // 蒙皮之后包围盒不可信
    this.group.add(mesh);
    this.parts.set(slot, { item, mesh, geoUrl: item.mesh });
    this.#refresh();
  }

  /** 一次性设置整套穿搭（初始化/重置） */
  async setOutfit(worn) {
    await Promise.all(SLOT_ORDER.map((slot) => this.wear(slot, worn[slot] ?? null)));
  }

  /** 播放该槽位对应的换装动作（斗篷有两个动作，随机一个） */
  async playActFor(slot) {
    let clipName = this.animInfo.bySlot[slot];
    if (Array.isArray(clipName)) clipName = clipName[Math.floor(Math.random() * clipName.length)];
    const clip = clipName && this.animInfo.acts.clips[clipName];
    if (!clip) return;
    this.warmUp();
    const bank = await this.acts;
    this.player.play(bank, clip);
    this.viewer.invalidate();
  }

  #unmount(slot) {
    const p = this.parts.get(slot);
    if (!p) return;
    this.group.remove(p.mesh);
    releaseGeometry(p.geoUrl);
    this.parts.delete(slot);
  }

  /** 穿戴偏移 + 动画/发光状态：每次穿脱后统一重算 */
  #refresh() {
    const { body, neck, feet } = this.worn;
    const v = (arr) => (arr ? arr : [0, 0, 0]);
    // 斗篷偏移取颈饰的，没戴颈饰才取身体的
    const wing = v((neck ?? body)?.off?.wing);
    const neckOff = v(body?.off?.neck);
    for (const [slot, { item, mesh }] of this.parts) {
      let o = [0, 0, 0];
      if (slot === 'neck') o = neckOff;
      else if (slot === 'wing') o = wing;
      else if (slot === 'feet') o = [0, item.off?.footY ?? 0, 0];
      mesh.position.set(o[0], o[1], o[2]);
    }
    const { animatedMaterials } = this.viewer;
    animatedMaterials.clear();
    let glow = false;
    for (const { mesh } of this.parts.values()) {
      if (mesh.material.userData.animated) animatedMaterials.add(mesh.material);
      glow ||= mesh.material.userData.glow;
    }
    this.viewer.setGlow(glow);
    this.viewer.invalidate();
  }
}
