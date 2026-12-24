// 角色着色器：游戏 ramp 材质的近似 —— 贴图×染色×(环境+主光+补光) + 高光/菲涅尔 + 自定义 tonemap，
// 外加发光斗篷用的星光闪烁、流动光带和布料摆动。
//
// 所有开关都是 uniform 或 define，一个程序就能覆盖所有部件。

export const VERTEX = /* glsl */ `
  varying vec3 vNormalW;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  #ifdef SKY_LIGHTMAP
    attribute vec2 auv1;
    varying vec2 vUv1;
  #endif
  uniform float uTime;
  uniform float uClothWave;

  #ifdef SKY_SKINNED
    attribute vec4 boneIndices;
    attribute vec4 boneWeights;
    // 所有蒙皮部件共用一张骨骼纹理：每骨一行，4 个 RGBA32F 纹素 = 一个 mat4
    uniform sampler2D uBoneTexture;
    mat4 boneMatrix(float i) {
      int row = int(i + 0.5);
      return mat4(
        texelFetch(uBoneTexture, ivec2(0, row), 0), texelFetch(uBoneTexture, ivec2(1, row), 0),
        texelFetch(uBoneTexture, ivec2(2, row), 0), texelFetch(uBoneTexture, ivec2(3, row), 0));
    }
  #endif

  void main() {
    vec3 pos = position;
    vec3 nrm = normal;
    #ifdef SKY_SKINNED
      // 每个骨矩阵要读取 4 个纹素，只取实际参与蒙皮的骨槽。
      mat4 skin = boneMatrix(boneIndices.x) * boneWeights.x;
      if (boneWeights.y > 0.0) skin += boneMatrix(boneIndices.y) * boneWeights.y;
      if (boneWeights.z > 0.0) skin += boneMatrix(boneIndices.z) * boneWeights.z;
      if (boneWeights.w > 0.0) skin += boneMatrix(boneIndices.w) * boneWeights.w;
      // 没有权重的顶点退化成单位阵，避免塌到原点
      if (dot(boneWeights, vec4(1.0)) < 0.0001) skin = mat4(1.0);
      pos = (skin * vec4(position, 1.0)).xyz;
      nrm = (skin * vec4(normal, 0.0)).xyz;
    #endif
    if (uClothWave > 0.0001) {
      // 相位沿 y 自上而下传播，多频叠加出褶皱，再乘一个阵风包络
      float gust = 0.65 + 0.35 * sin(uTime * 0.45);
      float ph = uTime * 1.6 - pos.y * 0.55;
      float sway = (sin(ph) + 0.55 * sin(ph * 0.53 + pos.x * 1.3) + 0.3 * sin(ph * 1.7 + pos.z * 1.1)) * uClothWave * gust;
      pos.x += sway;
      pos.z += cos(ph * 0.75 + pos.z * 0.6) * uClothWave * gust * 0.4;
    }
    vec3 wn = mat3(modelMatrix) * nrm;
    vNormalW = dot(wn, wn) > 1e-8 ? normalize(wn) : vec3(0.0, 1.0, 0.0);
    vUv = uv;
    #ifdef SKY_LIGHTMAP
      vUv1 = auv1;
    #endif
    vec4 wp = modelMatrix * vec4(pos, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec3 vNormalW;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  #ifdef SKY_LIGHTMAP
    varying vec2 vUv1;
    uniform sampler2D uLightTex;
  #endif

  uniform vec3 uLightDir, uFillDir, uAmbient, uKey, uFill;
  uniform sampler2D uTex;
  uniform bool uHasTex;
  uniform vec3 uLinearTint;
  
  uniform float uOpacity;
  uniform float uAlphaTest;
  uniform float uEmissive;
  uniform float uTime;
  uniform bool uSparkle;
  uniform float uFlowTrail, uFlowSpeed;
  uniform vec3 uFlowColor;

  const float EXPOSURE = 0.62;
  const float TONE_DESAT = 0.08;
  const float SPEC = 0.08, SHININESS = 16.0, FRESNEL = 0.06;

  // 2018 复古 tonemap 末段：Reinhard² 压缩，再手动编码到 sRGB（输出走线性 framebuffer）
  vec3 softClip(vec3 c) {
    c *= EXPOSURE;
    vec3 r = c / (c + 0.25);
    c = clamp(r * r, 0.0, 1.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }
  // 贴图是 sRGB 存储，游戏里 GPU 硬件解码，这里手动做
  vec3 srgb2lin(vec3 c) {
    return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
  }

  void main() {
    vec3 base = vec3(1.0);
    float alpha = uOpacity;
    if (uHasTex) {
      vec4 t = texture2D(uTex, vUv);
      base *= srgb2lin(t.rgb);
      alpha *= t.a;
    }
    if (uAlphaTest > 0.0 && alpha < uAlphaTest) discard;

    vec3 N = dot(vNormalW, vNormalW) > 1e-8 ? normalize(vNormalW) : vec3(0.0, 1.0, 0.0);
    if (!gl_FrontFacing) N = -N;
    // three 把半透明双面材质拆成两遍画：背面那遍翻转了绕序，gl_FrontFacing 仍是 true。
    #ifdef FLIP_SIDED
      N = -N;
    #endif
    vec3 L = uLightDir;
    float NdotL = max(dot(N, L), 0.0);
    float NdotF = max(dot(N, uFillDir), 0.0) * 0.35;
    vec3 keyC = uKey * NdotL, fillC = uFill * NdotF;
    vec3 lighting = uAmbient + keyC + fillC;
    #ifdef SKY_LIGHTMAP
      // 烘焙光照/AO：.x 调直射，.y 调环境遮蔽
      vec2 ao = texture2D(uLightTex, vUv1).xy;
      lighting = uAmbient * ao.y + (keyC + fillC) * ao.x;
    #endif

    vec3 vd = cameraPosition - vWorldPos;
    vec3 V = dot(vd, vd) > 1e-8 ? normalize(vd) : vec3(0.0, 0.0, 1.0);
    vec3 halfDir = L + V;
    vec3 H = dot(halfDir, halfDir) > 1e-8 ? normalize(halfDir) : vec3(0.0);
    float spec = pow(max(dot(N, H), 0.0), SHININESS) * SPEC * NdotL;
    // 浮点误差可能让点积略大于 1，pow 的底数不能为负。
    float edge = 1.0 - clamp(dot(N, V), 0.0, 1.0);
    float fres = pow(edge, 5.0) * FRESNEL;
    vec3 gloss = uKey * spec + uFill * fres;

    base *= uLinearTint;
    // 发光半透明斗篷：边缘用菲涅尔羽化，近似游戏里 noise+capeIntegrity 的渐变透明
    if (uEmissive > 0.01 && uOpacity < 0.99) {
      alpha *= mix(1.0, 0.45, pow(edge, 3.0));
    }

    float g = dot(base, vec3(0.2126, 0.7152, 0.0722));
    vec3 lit = mix(base, vec3(g), TONE_DESAT) * lighting + gloss;
    lit += lit * uEmissive * (base * 0.8 + 0.2);
    vec3 col = softClip(lit);
    if (uEmissive > 0.01) col += max(vec3(0.0), lit - 0.5) * uEmissive * 1.2;

    if (uSparkle) {
      vec2 sp = gl_FragCoord.xy * 0.045;
      vec2 sid = floor(sp);
      float h = fract(sin(dot(sid, vec2(127.1, 311.7))) * 43758.5453);
      float star = smoothstep(0.86, 0.95, h) * (1.0 - smoothstep(0.06, 0.35, length(fract(sp) - 0.5)));
      star *= 0.5 + 0.5 * sin(uTime * 3.2 + h * 6.2831);
      col += vec3(star) * 1.8;
    }
    if (uFlowTrail > 0.01) {
      float ft = uTime * uFlowSpeed;
      float band = sin(vUv.x * 10.0 - ft * 1.6) * 0.5 + 0.5;
      float band2 = sin(vUv.y * 7.0 + ft * 1.1 + 1.7) * 0.5 + 0.5;
      float trail = smoothstep(0.62, 1.0, band * band2) * (0.5 + 0.5 * sin(uTime * 2.4));
      col += uFlowTrail * trail * uFlowColor;
    }
    gl_FragColor = vec4(col, alpha);
  }
`;
