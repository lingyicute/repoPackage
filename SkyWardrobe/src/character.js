// 角色：按槽位管理已穿戴的部件，负责加载、复用、摆放和换装动画。
import * as THREE from 'three';
import { loadGeometry, releaseGeometry, loadBank, retryTexture } from './assets.js';
import { getMaterial } from './materials.js';
import { AnimPlayer } from './anim.js';
import { MODEL_SCALE, SLOT_ORDER } from './config.js';

export class Character {
  constructor(viewer, animInfo, onWornChange) {
    this.onWornChange = onWornChange;
    this.viewer = viewer;
    this.animInfo = animInfo;
    this.group = new THREE.Group();
    this.group.scale.setScalar(MODEL_SCALE);
    this.group.rotation.y = Math.PI;
    viewer.scene.add(this.group);

    this.player = new AnimPlayer(animInfo.slots);
    this.parts = new Map();        // slot → { item, mesh, geoUrl }
    this.tokens = {};              // slot → 最新的换装请求号，用来丢弃过期结果
    this.actToken = 0;
    this.restFrame = Math.random() < 0.5 ? 0 : 1; // 站姿：两个换斗篷动作的最后一帧，随机取一
    this.poses = null;
    this.#ensurePoses();
    this.acts = null;

    viewer.tick = (dt) => this.player.update(dt);
  }

  get worn() {
    return Object.fromEntries([...this.parts].map(([slot, p]) => [slot, p.item]));
  }

  // 加载导出器、骨架和贴图期间仍能换装。只复制会变的姿势和偏移。
  snapshotForExport() {
    const meshes = Array.from(this.parts.values(), ({ mesh }) => ({
      geometry: mesh.geometry, material: mesh.material, position: mesh.position.clone(),
    }));
    if (!meshes.length) throw new Error('当前没有可导出的模型');
    return { meshes, pose: this.player.data.slice(), liftY: this.group.position.y, animInfo: this.animInfo };
  }

  #ensurePoses() {
    if (!this.poses) {
      const { url, names } = this.animInfo.poses;
      this.poses = loadBank(url, (names?.length ?? 2) * this.player.stride)
        .then((bank) => this.player.setRest(bank, this.restFrame));
      this.poses.catch(() => { this.poses = null; });
    }
    return this.poses;
  }

  /** 预加载换装动作（一个 1 MB 左右的文件），空闲时调用 */
  warmUp() {
    if (!this.acts) {
      const { url, clips } = this.animInfo.acts;
      const frames = Math.max(...Object.values(clips).map(({ start, frames }) => start + frames));
      this.acts = loadBank(url, frames * this.player.stride);
      this.acts.catch(() => { this.acts = null; });
    }
    return this.acts;
  }

  // 选回当前穿搭也要让在途的换装请求失效。
  cancelWear(slot) {
    if (!slot) this.actToken++;
    for (const key of slot ? [slot] : SLOT_ORDER) this.tokens[key] = (this.tokens[key] ?? 0) + 1;
  }

  /**
   * 穿上 / 脱下一个槽位。先把新部件完整构建好，再替换旧的；
   * 加载失败时旧部件保持不动。
   * @returns {Promise<boolean>} 是否实际完成了本次穿脱（未过期、未失败）
   */
  async wear(slot, item) {
    const token = (this.tokens[slot] = (this.tokens[slot] ?? 0) + 1);
    if (!item || item.none) {
      if (this.parts.has(slot)) {
        this.#unmount(slot);
        this.#refresh();
      }
      return true;
    }

    const skinned = !!item.skinned;
    const geoReq = loadGeometry(item.mesh, { retain: true });
    let geo, mat;
    try {
      [geo, mat] = await Promise.all([
        geoReq,
        getMaterial(item, skinned, this.player.texture),
        this.#ensurePoses(), // 蒙皮部件需要先有姿势，否则会闪一下 T-pose
      ]);
    } catch (err) {
      // 几何体自己加载失败时缓存条目已被移除，不能 release（会误减同名新条目的引用）；
      // 是材质/姿势失败的话，几何体仍会加载完成，要等它完成后释放这次持有的引用，否则永远无法被淘汰
      geoReq.then(() => releaseGeometry(item.mesh), () => {});
      console.warn('部件加载失败，保留旧部件:', slot, item.id, err);
      return false;
    }
    if (token !== this.tokens[slot]) {
      releaseGeometry(item.mesh);
      return false;
    }

    this.#unmount(slot);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = slot;
    mesh.renderOrder = SLOT_ORDER.indexOf(slot);
    mesh.frustumCulled = false; // 蒙皮之后包围盒不可信
    this.group.add(mesh);
    this.parts.set(slot, { item, mesh, geoUrl: item.mesh });
    this.#refresh();
    return true;
  }

  /** 一次性设置整套穿搭（初始化/重置），全部成功且未被后续操作覆盖才返回 true。 */
  async setOutfit(worn) {
    this.actToken++; // 空槽不再触发刷新，重置时仍要取消等待中的动作。
    // 脱下是同步的，合并偏移和材质更新；空槽也要取消上一轮加载。
    const before = this.parts.size;
    const requests = SLOT_ORDER.map((slot) => {
      const item = worn[slot];
      if (item && !item.none) {
        if (this.parts.get(slot)?.item !== item) return this.wear(slot, item);
        // 保留未变的网格，仍要取消在途替换，并重试上下文恢复失败的贴图。
        this.cancelWear(slot);
        retryTexture(item.diffuse);
        retryTexture(item.light);
        return true;
      }
      this.cancelWear(slot);
      this.#unmount(slot);
      return true;
    });
    if (this.parts.size !== before) this.#refresh();
    // 先完成的槽位也可能在等待其他部件时被重新选择。
    const tokens = { ...this.tokens };
    const results = await Promise.all(requests);
    return SLOT_ORDER.every((slot, i) => results[i] && tokens[slot] === this.tokens[slot]);
  }

  /** 播放该槽位对应的换装动作（斗篷有两个动作，随机一个） */
  async playActFor(slot) {
    let clipName = this.animInfo.bySlot[slot];
    if (Array.isArray(clipName)) clipName = clipName[Math.floor(Math.random() * clipName.length)];
    const clip = clipName && this.animInfo.acts.clips[clipName];
    if (!clip) return;
    const token = ++this.actToken;
    try {
      const bank = await this.warmUp();
      if (token !== this.actToken) return;
      this.player.play(bank, clip);
      this.viewer.invalidate();
    } catch { /* 动作加载失败不影响换装 */ }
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
    // 穿搭已变，动作库加载完成后不能再补播上一套的动作。
    this.actToken++;
    const worn = this.worn;
    const { body, neck, wing: wingItem, feet } = worn;
    const v = (arr) => (arr ? arr : [0, 0, 0]);
    // 斗篷偏移取颈饰的，没戴颈饰才取身体的
    const wing = v(neck?.off?.wing ?? body?.off?.wing);
    const bNeck = v(body?.off?.neck);
    const wNeck = v(wingItem?.off?.neck);
    const neckOff = [bNeck[0] + wNeck[0], bNeck[1] + wNeck[1], bNeck[2] + wNeck[2]];
    for (const [slot, { mesh }] of this.parts) {
      let o = [0, 0, 0];
      if (slot === 'neck') o = neckOff;
      else if (slot === 'wing') o = wing;
      mesh.position.set(o[0], o[1], o[2]);
    }
    // footY 是世界空间（米）的垫高，避免高跟/厚底靴陷进地面
    this.group.position.y = feet?.off?.footY ?? 0;

    const { animatedMaterials } = this.viewer;
    animatedMaterials.clear();
    let glow = false;
    for (const { mesh } of this.parts.values()) {
      if (mesh.material.userData.animated) animatedMaterials.add(mesh.material);
      glow ||= mesh.material.userData.glow;
    }
    this.viewer.setGlow(glow);
    this.viewer.invalidate();
    this.onWornChange?.(worn);
  }
}
