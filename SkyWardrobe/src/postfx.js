// 泛光：只在场景里有发光斗篷时才启用。
// 场景渲染到（带 MSAA 的）离屏目标 → 半分辨率提亮 → 一次横向 + 一次纵向模糊 → 叠加回屏幕，一共 5 个 pass。
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VS = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const frag = (body, uniforms) => ({
  vertexShader: VS, depthTest: false, depthWrite: false, uniforms,
  fragmentShader: `varying vec2 vUv; ${body}`,
});

export class Bloom {
  constructor(renderer, { samples = 4, strength = 1.2, threshold = 0.85 } = {}) {
    this.renderer = renderer;
    this.samples = samples;
    const hdr = renderer.extensions.has('EXT_color_buffer_half_float') || renderer.extensions.has('EXT_color_buffer_float');
    const opts = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType };
    // 场景绘制需要深度测试，后续全屏处理只读取解析后的颜色。
    this.scene = new THREE.WebGLRenderTarget(2, 2, {
      ...opts, depthBuffer: true, samples, resolveDepthBuffer: false, storeMultisampledDepthBuffer: false,
    });
    this.ping = new THREE.WebGLRenderTarget(2, 2, opts);
    this.pong = new THREE.WebGLRenderTarget(2, 2, opts);

    this.extract = new THREE.ShaderMaterial(frag(/* glsl */ `
      uniform sampler2D tex; uniform float threshold;
      void main(){
        vec3 c = texture2D(tex, vUv).rgb;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        gl_FragColor = vec4(c * (max(0.0, l - threshold) / max(l, 1e-4)), 1.0);
      }`, { tex: { value: null }, threshold: { value: threshold } }));
    this.blur = new THREE.ShaderMaterial(frag(/* glsl */ `
      uniform sampler2D tex; uniform vec2 texel;
      void main(){
        vec3 s = texture2D(tex, vUv).rgb * 0.227027;
        s += (texture2D(tex, vUv + texel * 3.2).rgb + texture2D(tex, vUv - texel * 3.2).rgb) * 0.3162162;
        s += (texture2D(tex, vUv + texel * 7.5).rgb + texture2D(tex, vUv - texel * 7.5).rgb) * 0.0702703;
        gl_FragColor = vec4(s, 1.0);
      }`, { tex: { value: null }, texel: { value: new THREE.Vector2() } }));
    this.combine = new THREE.ShaderMaterial(frag(/* glsl */ `
      uniform sampler2D base; uniform sampler2D glow; uniform float strength;
      void main(){ gl_FragColor = vec4(texture2D(base, vUv).rgb + texture2D(glow, vUv).rgb * strength, 1.0); }`,
    { base: { value: null }, glow: { value: null }, strength: { value: strength } }));
    this.quad = new FullScreenQuad(this.extract);
  }

  resize() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(2, size.x >> 1), h = Math.max(2, size.y >> 1);
    if (this.size && this.scene.width === size.x && this.scene.height === size.y && this.size[0] === w && this.size[1] === h) return;
    this.scene.setSize(size.x, size.y);
    this.ping.setSize(w, h);
    this.pong.setSize(w, h);
    this.size = [w, h];
  }

  pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  render(scene, camera) {
    const r = this.renderer;
    if (!this.size) this.resize();
    const [w, h] = this.size;
    r.setRenderTarget(this.scene);
    r.render(scene, camera);

    this.extract.uniforms.tex.value = this.scene.texture;
    this.pass(this.extract, this.ping);
    this.blur.uniforms.tex.value = this.ping.texture;
    this.blur.uniforms.texel.value.set(1.6 / w, 0);
    this.pass(this.blur, this.pong);
    this.blur.uniforms.tex.value = this.pong.texture;
    this.blur.uniforms.texel.value.set(0, 1.6 / h);
    this.pass(this.blur, this.ping);

    this.combine.uniforms.base.value = this.scene.texture;
    this.combine.uniforms.glow.value = this.ping.texture;
    this.pass(this.combine, null);
  }

  dispose() {
    for (const t of [this.scene, this.ping, this.pong]) t.dispose();
    for (const m of [this.extract, this.blur, this.combine]) m.dispose();
    this.quad.dispose();
  }
}
