// 渲染器、相机、控制器，以及「按需渲染」的主循环。
//
// 循环只在这些情况下转：
//   • 自转开着 / 镜头阻尼还没停 / 换装动画在播
//   • 有布料或星光动画的部件，且最近 IDLE_ANIM_LINGER 毫秒内有过操作
// 其余时候一帧都不画；标签页隐藏时完全暂停。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Bloom } from './postfx.js';
import { sharedUniforms, setLightDirection } from './materials.js';
import { IDLE_ANIM_LINGER } from './config.js';

// 画质档位。未手动锁定时，帧率持续偏低会自动往下掉一档
export const QUALITY_TIERS = [
  { id: 'high', label: '高', pixelRatio: 1.5, bloom: true, samples: 4, desc: '1.5x 分辨率 · 泛光 · 4x MSAA' },
  { id: 'medium', label: '中', pixelRatio: 1.0, bloom: true, samples: 2, desc: '1.0x 分辨率 · 泛光 · 2x MSAA' },
  { id: 'low', label: '低', pixelRatio: 0.75, bloom: false, samples: 0, desc: '0.75x 分辨率 · 关闭泛光' },
];

const CAMERA_HOME = [0, 0.5, -2.2];
const TARGET_HOME = [0, 0.45, 0];

function detectLowEnd() {
  const mem = navigator.deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 8;
  return mem <= 4 || cores <= 4 || matchMedia('(pointer: coarse)').matches;
}

export function createViewer(canvas, container, { onFps, onContextRestored, onQualityChange, quality } = {}) {
  THREE.ColorManagement.enabled = false; // 着色器自己做 tonemap 和 sRGB 编码
  const lowEnd = detectLowEnd();
  const hasInitialQuality = Number.isInteger(quality) && quality >= 0 && quality < QUALITY_TIERS.length;
  let tier = hasInitialQuality ? quality : (lowEnd ? 1 : 0);
  let autoDowngrade = !hasInitialQuality;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowEnd, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = false; // 阴影是一张假的软影贴图，不跑 shadow pass

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  camera.position.set(...CAMERA_HOME);

  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, {
    enableDamping: true, dampingFactor: 0.08, minDistance: 0.4, maxDistance: 6,
    autoRotate: !matchMedia('(prefers-reduced-motion: reduce)').matches, autoRotateSpeed: 2,
  });
  controls.target.set(...TARGET_HOME);
  controls.update(0);
  controls.saveState();

  // 假阴影：一张预烘焙的径向渐变，贴在地面上
  const shadowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(0.45, 'rgba(0,0,0,0.28)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.3, 1.3),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -0.015;
  scene.add(shadow);

  // 渲染循环
  let bloom = null;
  let wantGlow = false;
  let contextLost = false;
  let dirty = true, raf = 0, inFrame = false, keepGoing = false, asleep = true;
  let last = performance.now(), lastActive = last, lastFx = 0, fxTime = 0, appliedFxTime = 0;
  const animatedMaterials = new Set();   // 只有这些材质的 uTime 会被更新
  let tick = () => false;                // 角色的逐帧更新，返回是否还要继续

  let slowFrames = 0, fpsFrames = 0, fpsSince = last;

  function applyQuality() {
    const q = QUALITY_TIERS[tier];
    const samples = q.samples;
    if (bloom && (!q.bloom || bloom.samples !== samples)) {
      bloom.dispose();
      bloom = null;
    }
    resize();
    invalidate(); // 分辨率相同的档位也可能切换泛光或 MSAA
  }

  const size = new THREE.Vector2();
  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, QUALITY_TIERS[tier].pixelRatio);
    // three 会向下取整物理尺寸，低画质下 1 个 CSS 像素可能变成 0。
    const minSize = Math.ceil(1 / ratio);
    const w = Math.max(minSize, container.clientWidth), h = Math.max(minSize, container.clientHeight);
    renderer.getSize(size);
    if (size.x === w && size.y === h && renderer.getPixelRatio() === ratio && camera.aspect === w / h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setDrawingBufferSize(w, h, ratio);
    bloom?.resize();
    invalidate();
    // 改尺寸会清空画布。ResizeObserver 排在本帧 rAF 之后，不当场补画就会闪一帧空白。
    if (!contextLost) render();
  }

  function schedule() {
    if (!raf && !document.hidden && !contextLost) {
      if (asleep) {
        asleep = false;
        last = performance.now();
        fpsSince = last;
        fpsFrames = 0;
        slowFrames = 0;
      }
      raf = requestAnimationFrame(frame);
    }
  }

  /** 请求重画。循环内部触发的（镜头阻尼、自转）只表示「这一帧有变化」，不算用户操作。 */
  function invalidate() {
    dirty = true;
    if (inFrame) { keepGoing = true; return; }
    lastActive = performance.now();
    schedule();
  }

  function frame(now) {
    raf = 0;
    inFrame = true; keepGoing = false;
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;

    const animState = tick(dt);
    const animating = !!animState;
    if (animating) keepGoing = true;
    if (animState === 2 || animState === true) dirty = true;
    controls.update(dt);
    const spinning = controls.autoRotate;

    const lively = animatedMaterials.size > 0 && (spinning || now - lastActive < IDLE_ANIM_LINGER);
    if (lively) {
      keepGoing = true;
      fxTime += Math.min(dt, 0.05);
      if (now - lastFx >= 33) { // 布料/星光 30fps 就够了
        lastFx = now;
        appliedFxTime = fxTime;
        for (const m of animatedMaterials) m.uniforms.uTime.value = appliedFxTime;
        dirty = true;
      }
    }

    if (dirty) {
      render();
      fpsFrames++;
    }

    // 全速渲染时统计帧率；未手动锁定时，持续低于 ~36fps 就降档
    if (autoDowngrade && (spinning || animating)) {
      slowFrames = dt > 0.045 ? slowFrames + 1 : Math.max(0, slowFrames - 2);
      if (slowFrames > 60 && tier < QUALITY_TIERS.length - 1) {
        tier++;
        slowFrames = 0;
        applyQuality();
        onQualityChange?.(tier, QUALITY_TIERS[tier]);
      }
    } else slowFrames = 0;

    if (now - fpsSince >= 500) {
      onFps?.(Math.round((fpsFrames * 1000) / (now - fpsSince)));
      fpsFrames = 0; fpsSince = now;
    }
    inFrame = false;
    if (keepGoing || spinning) schedule();
    else {
      asleep = true;
      fpsFrames = 0;
      slowFrames = 0;
      onFps?.(null); // 休眠
    }
  }

  function render() {
    for (const m of animatedMaterials) {
      if (m.uniforms.uTime.value !== appliedFxTime) m.uniforms.uTime.value = appliedFxTime;
    }
    dirty = false;
    draw();
  }

  function draw() {
    const q = QUALITY_TIERS[tier];
    const useBloom = q.bloom && wantGlow;
    if (useBloom) {
      bloom ??= new Bloom(renderer, { samples: q.samples });
      bloom.render(scene, camera);
    } else {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    }
  }

  controls.addEventListener('change', invalidate);
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  // 跨屏时 CSS 尺寸可能不变，ResizeObserver 收不到像素比变化。
  const resolutionQuery = () => matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
  let resolution = resolutionQuery();
  function onResolutionChange() {
    resolution.removeEventListener('change', onResolutionChange);
    resolution = resolutionQuery();
    resolution.addEventListener('change', onResolutionChange);
    resize();
  }
  resolution.addEventListener('change', onResolutionChange);
  const onVis = () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; asleep = true; }
    else invalidate();
  };
  document.addEventListener('visibilitychange', onVis);
  const onCtxLost = (e) => {
    e.preventDefault();
    contextLost = true;
    // 恢复后不能再用新上下文删除旧的帧缓冲和纹理。
    bloom?.dispose();
    bloom = null;
    cancelAnimationFrame(raf); raf = 0; asleep = true;
  };
  const onCtxRestored = () => {
    contextLost = false;
    // 先同步装好占位图，异步恢复的贴图按需请求重绘。
    Promise.resolve(onContextRestored?.(invalidate)).catch(() => {});
    applyQuality();
  };
  canvas.addEventListener('webglcontextlost', onCtxLost);
  canvas.addEventListener('webglcontextrestored', onCtxRestored);
  applyQuality();

  // 光照
  const hex = (h, k) => new THREE.Color(h).toArray().map((v) => v * k);
  /** state: { bg, ambient, ambientInt, key, keyInt, az, el, fill, fillInt }，颜色为 #rrggbb 或数字 */
  function setLighting(s) {
    scene.background = new THREE.Color(s.bg);
    sharedUniforms.uAmbient.value.set(...hex(s.ambient, s.ambientInt));
    sharedUniforms.uKey.value.set(...hex(s.key, s.keyInt));
    sharedUniforms.uFill.value.set(...hex(s.fill, s.fillInt));
    const az = (s.az * Math.PI) / 180, el = (s.el * Math.PI) / 180;
    const dir = setLightDirection(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    // 影子往主光反方向偏一点
    shadow.position.x = -dir.x * 0.12;
    shadow.position.z = -dir.z * 0.12;
    invalidate();
  }

  return {
    renderer, scene, camera, controls, invalidate, setLighting, animatedMaterials,
    set tick(fn) { tick = fn; },
    setGlow(on) {
      if (on === wantGlow) return;
      wantGlow = on;
      // 全屏 MSAA 浮点缓冲很占显存，没有发光部件时不留着。
      if (!on) { bloom?.dispose(); bloom = null; }
      invalidate();
    },
    setSpin(on) { controls.autoRotate = on; invalidate(); },
    resetCamera() {
      const damp = controls.enableDamping, spin = controls.autoRotate;
      // reset() 内部也会 update，先在旧位置消耗剩余的旋转和平移。
      controls.autoRotate = false;
      controls.enableDamping = false;
      controls.update(0);
      controls.reset();
      controls.autoRotate = spin;
      controls.enableDamping = damp;
      invalidate();
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      resolution.removeEventListener('change', onResolutionChange);
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('webglcontextlost', onCtxLost);
      canvas.removeEventListener('webglcontextrestored', onCtxRestored);
      controls.dispose();
      bloom?.dispose();
      shadow.geometry.dispose();
      shadow.material.dispose();
      shadowTex.dispose();
      renderer.dispose();
    },
    resize,
    setQuality(nextTier, { auto = false } = {}) {
      const clamped = Math.max(0, Math.min(QUALITY_TIERS.length - 1, Number(nextTier) || 0));
      autoDowngrade = auto;
      slowFrames = 0;
      if (clamped !== tier) {
        tier = clamped;
        applyQuality();
        onQualityChange?.(tier, QUALITY_TIERS[tier]);
      }
      return tier;
    },
    get quality() { return tier; },
  };
}
