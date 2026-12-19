import * as THREE from 'three';
import { VERTEX, FRAGMENT } from './shader.js';
import { loadTexture, retryTexture } from './assets.js';

// 所有材质共享这几个 uniform 对象：换环境光只需要改一次值，不用遍历场景
export const sharedUniforms = {
  uLightDir: { value: new THREE.Vector3() },
  uFillDir: { value: new THREE.Vector3() },
  uAmbient: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
  uKey: { value: new THREE.Vector3(1, 1, 1) },
  uFill: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
};

export function setLightDirection(x, y, z) {
  sharedUniforms.uFillDir.value.set(-z, y * 0.3, x).normalize();
  return sharedUniforms.uLightDir.value.set(x, y, z).normalize();
}
setLightDirection(-0.4, 0.8, -0.5);

const FALLBACK_TEX = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
FALLBACK_TEX.needsUpdate = true;

// hsv: h 0-360, s 0-100, v 0-100
function hsvToRgb([h, s, v]) {
  const f = (n) => {
    const k = (((n + h / 60) % 6) + 6) % 6;
    return (v / 100) * (1 - (s / 100) * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return new THREE.Vector3(f(5), f(3), f(1));
}

const cache = new Map();

/**
 * 同样的 (贴图, 染色, 特效, 是否蒙皮) 只创建一个材质，换装时直接复用。
 * 材质持有的贴图在 loadTexture 里是常驻的，所以不会出现「材质还在用、贴图已被释放」。
 */
export function getMaterial(item, skinned, boneTexture) {
  const key = JSON.stringify([skinned, item.diffuse, item.light, item.hsv, item.override, item.fx]);
  let p = cache.get(key);
  if (!p) {
    p = create(item, skinned, boneTexture);
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  } else {
    // 命中材质缓存不会再走 loadTexture。
    retryTexture(item.diffuse);
    retryTexture(item.light);
  }
  return p;
}

async function create(item, skinned, boneTexture) {
  const [tex, lightTex] = await Promise.all([loadTexture(item.diffuse), loadTexture(item.light)]);
  const fx = item.fx ?? {};
  const transparent = !!fx.transparent;
  const defines = {};
  if (skinned) defines.SKY_SKINNED = '';
  if (lightTex) defines.SKY_LIGHTMAP = '';

  const tint = item.hsv ? hsvToRgb(item.hsv) : new THREE.Vector3(1, 1, 1);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    defines,
    side: THREE.DoubleSide,
    transparent,
    depthWrite: !transparent,
    uniforms: {
      ...sharedUniforms,
      uTex: { value: tex ?? FALLBACK_TEX },
      uHasTex: { value: !!tex },
      uLightTex: { value: lightTex },
      uTint: { value: tint }, // 导出保留 sRGB 原值
      uLinearTint: { value: new THREE.Color(tint.x, tint.y, tint.z).convertSRGBToLinear() },
      uOverride: { value: !!item.override },
      uOpacity: { value: fx.opacity ?? 1 },
      uAlphaTest: { value: fx.alphaTest ?? 0 },
      uEmissive: { value: fx.emissive ?? 0 },
      uSparkle: { value: !!fx.sparkle },
      uFlowTrail: { value: fx.flowTrail ?? 0 },
      uFlowSpeed: { value: fx.flowSpeed ?? 1 },
      uFlowColor: { value: new THREE.Color(fx.flowColor ?? 0x8fc8ff) },
      uClothWave: { value: fx.clothWave ?? 0 },
      uTime: { value: 0 },
      ...(skinned ? { uBoneTexture: { value: boneTexture } } : {}),
    },
  });
  // 只有带动画的材质才需要每帧更新 uTime；发光的才需要 bloom
  mat.userData.animated = !!(fx.clothWave || fx.sparkle || fx.flowTrail);
  mat.userData.glow = (fx.emissive ?? 0) > 0.01;
  return mat;
}
