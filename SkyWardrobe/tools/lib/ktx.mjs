// ETC2 / EAC / ASTC 软解码器（仅构建期使用）。
// ETC1 / ETC2 查表
// 亮度修正表 (ETC1)
const ETC1_MODIFIER = [
  [2, 8, -2, -8],
  [5, 17, -5, -17],
  [9, 29, -9, -29],
  [13, 42, -13, -42],
  [18, 60, -18, -60],
  [24, 80, -24, -80],
  [33, 106, -33, -106],
  [47, 183, -47, -183],
];
// ETC2 distance 表 (T/H 模式)
const ETC2_DISTANCE = [3, 6, 11, 16, 23, 32, 41, 64];
// EAC alpha 修正表
const EAC_MODIFIER = [
  [-3, -6, -9, -15, 2, 5, 8, 14],
  [-3, -7, -10, -13, 2, 6, 9, 12],
  [-2, -5, -8, -13, 1, 4, 7, 12],
  [-2, -4, -6, -13, 1, 3, 5, 12],
  [-3, -6, -8, -12, 2, 5, 7, 11],
  [-3, -7, -9, -11, 2, 6, 8, 10],
  [-4, -7, -8, -11, 3, 6, 7, 10],
  [-3, -5, -8, -11, 2, 4, 7, 10],
  [-2, -6, -8, -10, 1, 5, 7, 9],
  [-2, -5, -8, -10, 1, 4, 7, 9],
  [-2, -4, -8, -10, 1, 3, 7, 9],
  [-2, -5, -7, -10, 1, 4, 6, 9],
  [-3, -4, -7, -10, 2, 3, 6, 9],
  [-1, -2, -3, -10, 0, 1, 2, 9],
  [-4, -6, -8, -9, 3, 5, 7, 8],
  [-3, -5, -7, -9, 2, 4, 6, 8],
];

function clamp255(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}
function extend4to8(c) {
  return (c << 4) | c;
}
function extend5to8(c) {
  return (c << 3) | (c >> 2);
}

// ETC2 RGB 块解码（8 字节 → 4x4 RGBA）
// out: Uint8Array(width*height*4), bx/by: 块坐标
function decodeEtc2RgbBlock(dv, off, out, width, height, bx, by) {
  // 读高低 32 位（大端）
  const bhi = dv.getUint32(off, false);
  const blo = dv.getUint32(off + 4, false);

  const R = (bhi >>> 27) & 0x1f;
  const dR = signed3((bhi >>> 24) & 0x07);
  const G = (bhi >>> 19) & 0x1f;
  const dG = signed3((bhi >>> 16) & 0x07);
  const B = (bhi >>> 11) & 0x1f;
  const dB = signed3((bhi >>> 8) & 0x07);

  const diffbit = (bhi >>> 1) & 1;
  const flipbit = bhi & 1;

  let pixels; // 16 个 [r,g,b]
  if (diffbit === 0) {
    // individual 模式判定要看差分溢出，否则可能是 T/H/Planar
    pixels = decodeIndividual(bhi, blo, flipbit);
  } else {
    // 检查差分溢出 → T / H / Planar 模式
    const r5 = R + dR,
      g5 = G + dG,
      b5 = B + dB;
    if (r5 < 0 || r5 > 31) {
      pixels = decodeT(bhi, blo);
    } else if (g5 < 0 || g5 > 31) {
      pixels = decodeH(bhi, blo);
    } else if (b5 < 0 || b5 > 31) {
      pixels = decodePlanar(bhi, blo);
    } else {
      pixels = decodeDifferential(bhi, blo, flipbit);
    }
  }

  // 写入输出（ETC 块内像素顺序：列优先，x*4+y）
  for (let i = 0; i < 16; i++) {
    const px = bx * 4 + (i >> 2);
    const py = by * 4 + (i & 3);
    if (px >= width || py >= height) continue;
    const o = (py * width + px) * 4;
    out[o] = pixels[i][0];
    out[o + 1] = pixels[i][1];
    out[o + 2] = pixels[i][2];
    out[o + 3] = 255;
  }
}

function signed3(v) {
  return v >= 4 ? v - 8 : v;
}

function pixelIndex(blo, i) {
  // 索引：msb 在 bit(16+i)，lsb 在 bit(i)
  const lsb = (blo >>> i) & 1;
  const msb = (blo >>> (16 + i)) & 1;
  return (msb << 1) | lsb;
}

function decodeIndividual(bhi, blo, flip) {
  const r1 = extend4to8((bhi >>> 28) & 0x0f),
    r2 = extend4to8((bhi >>> 24) & 0x0f);
  const g1 = extend4to8((bhi >>> 20) & 0x0f),
    g2 = extend4to8((bhi >>> 16) & 0x0f);
  const b1 = extend4to8((bhi >>> 12) & 0x0f),
    b2 = extend4to8((bhi >>> 8) & 0x0f);
  const t1 = (bhi >>> 5) & 0x07,
    t2 = (bhi >>> 2) & 0x07;
  return assembleEtc1([r1, g1, b1], [r2, g2, b2], t1, t2, flip, blo);
}
function decodeDifferential(bhi, blo, flip) {
  const R = (bhi >>> 27) & 0x1f,
    dR = signed3((bhi >>> 24) & 0x07);
  const G = (bhi >>> 19) & 0x1f,
    dG = signed3((bhi >>> 16) & 0x07);
  const B = (bhi >>> 11) & 0x1f,
    dB = signed3((bhi >>> 8) & 0x07);
  const c1 = [extend5to8(R), extend5to8(G), extend5to8(B)];
  const c2 = [extend5to8(R + dR), extend5to8(G + dG), extend5to8(B + dB)];
  const t1 = (bhi >>> 5) & 0x07,
    t2 = (bhi >>> 2) & 0x07;
  return assembleEtc1(c1, c2, t1, t2, flip, blo);
}
function assembleEtc1(c1, c2, t1, t2, flip, blo) {
  const px = new Array(16);
  for (let i = 0; i < 16; i++) {
    const x = i >> 2,
      y = i & 3;
    let sub;
    if (flip === 0)
      sub = x < 2 ? 0 : 1; // 左右分块
    else sub = y < 2 ? 0 : 1; // 上下分块
    const base = sub === 0 ? c1 : c2;
    const tbl = sub === 0 ? t1 : t2;
    const idx = pixelIndex(blo, i);
    const mod = ETC1_MODIFIER[tbl][idx];
    px[i] = [clamp255(base[0] + mod), clamp255(base[1] + mod), clamp255(base[2] + mod)];
  }
  return px;
}
function decodeT(bhi, blo) {
  // T 模式：两个颜色 c0,c1（4位/通道），distance
  const r0a = (bhi >>> 27) & 0x03,
    r0b = (bhi >>> 24) & 0x03;
  const R0 = (r0a << 2) | r0b;
  const G0 = (bhi >>> 20) & 0x0f,
    B0 = (bhi >>> 16) & 0x0f;
  const R1 = (bhi >>> 12) & 0x0f,
    G1 = (bhi >>> 8) & 0x0f,
    B1 = (bhi >>> 4) & 0x0f;
  const da = (bhi >>> 2) & 0x03,
    db = (bhi >>> 0) & 0x01;
  const dist = ETC2_DISTANCE[(da << 1) | db];
  const c0 = [extend4to8(R0), extend4to8(G0), extend4to8(B0)];
  const c1 = [extend4to8(R1), extend4to8(G1), extend4to8(B1)];
  const paint = [
    c0,
    [clamp255(c1[0] + dist), clamp255(c1[1] + dist), clamp255(c1[2] + dist)],
    c1,
    [clamp255(c1[0] - dist), clamp255(c1[1] - dist), clamp255(c1[2] - dist)],
  ];
  const px = new Array(16);
  for (let i = 0; i < 16; i++) px[i] = paint[pixelIndex(blo, i)];
  return px;
}
function decodeH(bhi, blo) {
  const R0 = (bhi >>> 27) & 0x0f,
    G0a = (bhi >>> 24) & 0x07,
    G0b = (bhi >>> 20) & 0x01;
  const G0 = (G0a << 1) | G0b;
  const B0a = (bhi >>> 19) & 0x01,
    B0b = (bhi >>> 15) & 0x07;
  const B0 = (B0a << 3) | B0b;
  const R1 = (bhi >>> 11) & 0x0f,
    G1 = (bhi >>> 7) & 0x0f,
    B1a = (bhi >>> 3) & 0x0f;
  const B1 = B1a;
  const c0 = [extend4to8(R0), extend4to8(G0), extend4to8(B0)];
  const c1 = [extend4to8(R1), extend4to8(G1), extend4to8(B1)];
  const v0 = (c0[0] << 16) | (c0[1] << 8) | c0[2];
  const v1 = (c1[0] << 16) | (c1[1] << 8) | c1[2];
  const da = (bhi >>> 2) & 0x01,
    db = (bhi >>> 0) & 0x01;
  const dIdx = (da << 2) | (db << 1) | (v0 >= v1 ? 1 : 0);
  const dist = ETC2_DISTANCE[dIdx & 0x07];
  const paint = [
    [clamp255(c0[0] + dist), clamp255(c0[1] + dist), clamp255(c0[2] + dist)],
    [clamp255(c0[0] - dist), clamp255(c0[1] - dist), clamp255(c0[2] - dist)],
    [clamp255(c1[0] + dist), clamp255(c1[1] + dist), clamp255(c1[2] + dist)],
    [clamp255(c1[0] - dist), clamp255(c1[1] - dist), clamp255(c1[2] - dist)],
  ];
  const px = new Array(16);
  for (let i = 0; i < 16; i++) px[i] = paint[pixelIndex(blo, i)];
  return px;
}
function decodePlanar(bhi, blo) {
  const R0 = (bhi >>> 25) & 0x3f;
  const G0a = (bhi >>> 24) & 0x01,
    G0b = (bhi >>> 17) & 0x3f;
  const G0 = (G0a << 6) | G0b;
  const B0a = (bhi >>> 16) & 0x01,
    B0b = (bhi >>> 11) & 0x03, // 位 44..43，只有 2 位；位 45 是溢出标志的一部分
    B0c = (bhi >>> 7) & 0x07;
  const B0 = (B0a << 5) | (B0b << 3) | B0c;
  const RH1 = (bhi >>> 2) & 0x1f,
    RH0 = (bhi >>> 0) & 0x01;
  const RH = (RH1 << 1) | RH0;
  const GH = (blo >>> 25) & 0x7f;
  const BH = (blo >>> 19) & 0x3f;
  const RV = (blo >>> 13) & 0x3f;
  const GV = (blo >>> 6) & 0x7f;
  const BV = (blo >>> 0) & 0x3f;
  const ro = ext6(R0),
    go = ext7(G0),
    bo = ext6(B0);
  const rh = ext6(RH),
    gh = ext7(GH),
    bh = ext6(BH);
  const rv = ext6(RV),
    gv = ext7(GV),
    bv = ext6(BV);
  const px = new Array(16);
  for (let i = 0; i < 16; i++) {
    const x = i >> 2,
      y = i & 3;
    px[i] = [
      clamp255((x * (rh - ro) + y * (rv - ro) + 4 * ro + 2) >> 2),
      clamp255((x * (gh - go) + y * (gv - go) + 4 * go + 2) >> 2),
      clamp255((x * (bh - bo) + y * (bv - bo) + 4 * bo + 2) >> 2),
    ];
  }
  return px;
}
function ext6(c) {
  return (c << 2) | (c >> 4);
}
function ext7(c) {
  return (c << 1) | (c >> 6);
}

// EAC alpha 块解码（8 字节 → 16 个 alpha）
function decodeEacBlock(dv, off) {
  const base = dv.getUint8(off);
  const mulTbl = dv.getUint8(off + 1);
  const mult = (mulTbl >>> 4) & 0x0f;
  const tblIdx = mulTbl & 0x0f;
  // 48 位索引：拆成高 24 位(bit24..47)+低 24 位(bit0..23)，避开 BigInt（BigInt 移位极慢，
  // 整张图集上百万次会明显卡主线程）。每像素取 3 位不跨越 24 位边界，可安全用 Number 位运算。
  const hi = (dv.getUint8(off + 2) << 16) | (dv.getUint8(off + 3) << 8) | dv.getUint8(off + 4);
  const lo = (dv.getUint8(off + 5) << 16) | (dv.getUint8(off + 6) << 8) | dv.getUint8(off + 7);
  const alpha = new Array(16);
  const tbl = EAC_MODIFIER[tblIdx];
  for (let i = 0; i < 16; i++) {
    // 像素顺序同 ETC：列优先
    const shift = 45 - i * 3;
    const idx = shift >= 24 ? (hi >>> (shift - 24)) & 0x07 : (lo >>> shift) & 0x07;
    alpha[i] = clamp255(base + tbl[idx] * mult);
  }
  return alpha;
}

// KTX 解析 + 解码为 RGBA
const KTX_MAGIC = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x31, 0x31, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
// ETC2 内部格式常量
const GL_ETC2_RGB = 0x9274,
  GL_ETC2_SRGB = 0x9275;
const GL_ETC2_RGBA = 0x9278,
  GL_ETC2_SRGBA = 0x9279; // RGBA8 + EAC alpha
// ASTC 内部格式 -> block 尺寸 + 是否 sRGB（iOS 包用；0x93bx=LDR 线性, 0x93dx=sRGB）
const ASTC_FORMAT_TABLE = {
  0x93b0: { blockWidth: 4, blockHeight: 4, srgb: false }, // RGBA_ASTC_4x4
  0x93b4: { blockWidth: 6, blockHeight: 6, srgb: false }, // RGBA_ASTC_6x6
  0x93d0: { blockWidth: 4, blockHeight: 4, srgb: true }, // SRGB8_ALPHA8_ASTC_4x4
  0x93d4: { blockWidth: 6, blockHeight: 6, srgb: true }, // SRGB8_ALPHA8_ASTC_6x6
};

// ASTC 软解码（iOS 包的纹理是 ASTC，安卓是 ETC2）。
// 对外只有 astcDecode(src, width, height, blockWidth, blockHeight) -> RGBA 字节；
// 用到的只有 LDR 4x4 / 6x6，但 HDR 端点和多分区也都按规范实现了。
const astcDecode = (function () {
  function clamp(n, l, h) {
    return n <= l ? l : n >= h ? h : n;
  }
  function packRgba(r, g, b, a) {
    return (((a & 0xff) << 24) | ((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff)) >>> 0;
  }
  function halfToFloat(h) {
    const sign = (h & 0x8000) >> 15,
      exponent = (h & 0x7c00) >> 10,
      fraction = h & 0x03ff;
    if (exponent === 0) return (sign === 0 ? 1 : -1) * Math.pow(2, -14) * (fraction / 0x0400);
    else if (exponent === 0x1f) return fraction === 0 ? (sign === 0 ? Infinity : -Infinity) : NaN;
    return (sign === 0 ? 1 : -1) * Math.pow(2, exponent - 15) * (1 + fraction / 0x0400);
  }
  const BIT_REVERSE = new Uint8Array([
    0x00, 0x80, 0x40, 0xc0, 0x20, 0xa0, 0x60, 0xe0, 0x10, 0x90, 0x50, 0xd0, 0x30, 0xb0, 0x70, 0xf0, 0x08,
    0x88, 0x48, 0xc8, 0x28, 0xa8, 0x68, 0xe8, 0x18, 0x98, 0x58, 0xd8, 0x38, 0xb8, 0x78, 0xf8, 0x04, 0x84,
    0x44, 0xc4, 0x24, 0xa4, 0x64, 0xe4, 0x14, 0x94, 0x54, 0xd4, 0x34, 0xb4, 0x74, 0xf4, 0x0c, 0x8c, 0x4c,
    0xcc, 0x2c, 0xac, 0x6c, 0xec, 0x1c, 0x9c, 0x5c, 0xdc, 0x3c, 0xbc, 0x7c, 0xfc, 0x02, 0x82, 0x42, 0xc2,
    0x22, 0xa2, 0x62, 0xe2, 0x12, 0x92, 0x52, 0xd2, 0x32, 0xb2, 0x72, 0xf2, 0x0a, 0x8a, 0x4a, 0xca, 0x2a,
    0xaa, 0x6a, 0xea, 0x1a, 0x9a, 0x5a, 0xda, 0x3a, 0xba, 0x7a, 0xfa, 0x06, 0x86, 0x46, 0xc6, 0x26, 0xa6,
    0x66, 0xe6, 0x16, 0x96, 0x56, 0xd6, 0x36, 0xb6, 0x76, 0xf6, 0x0e, 0x8e, 0x4e, 0xce, 0x2e, 0xae, 0x6e,
    0xee, 0x1e, 0x9e, 0x5e, 0xde, 0x3e, 0xbe, 0x7e, 0xfe, 0x01, 0x81, 0x41, 0xc1, 0x21, 0xa1, 0x61, 0xe1,
    0x11, 0x91, 0x51, 0xd1, 0x31, 0xb1, 0x71, 0xf1, 0x09, 0x89, 0x49, 0xc9, 0x29, 0xa9, 0x69, 0xe9, 0x19,
    0x99, 0x59, 0xd9, 0x39, 0xb9, 0x79, 0xf9, 0x05, 0x85, 0x45, 0xc5, 0x25, 0xa5, 0x65, 0xe5, 0x15, 0x95,
    0x55, 0xd5, 0x35, 0xb5, 0x75, 0xf5, 0x0d, 0x8d, 0x4d, 0xcd, 0x2d, 0xad, 0x6d, 0xed, 0x1d, 0x9d, 0x5d,
    0xdd, 0x3d, 0xbd, 0x7d, 0xfd, 0x03, 0x83, 0x43, 0xc3, 0x23, 0xa3, 0x63, 0xe3, 0x13, 0x93, 0x53, 0xd3,
    0x33, 0xb3, 0x73, 0xf3, 0x0b, 0x8b, 0x4b, 0xcb, 0x2b, 0xab, 0x6b, 0xeb, 0x1b, 0x9b, 0x5b, 0xdb, 0x3b,
    0xbb, 0x7b, 0xfb, 0x07, 0x87, 0x47, 0xc7, 0x27, 0xa7, 0x67, 0xe7, 0x17, 0x97, 0x57, 0xd7, 0x37, 0xb7,
    0x77, 0xf7, 0x0f, 0x8f, 0x4f, 0xcf, 0x2f, 0xaf, 0x6f, 0xef, 0x1f, 0x9f, 0x5f, 0xdf, 0x3f, 0xbf, 0x7f,
    0xff,
  ]);
  const WEIGHT_MODE = new Int32Array([0, 0, 0, 3, 0, 5, 3, 0, 0, 0, 5, 3, 0, 5, 3, 0]);
  const WEIGHT_BITS = new Int32Array([0, 0, 1, 0, 2, 0, 1, 3, 0, 0, 1, 2, 4, 2, 3, 5]);
  const ENDPOINT_MODE = new Int32Array([0, 3, 5, 0, 3, 5, 0, 3, 5, 0, 3, 5, 0, 3, 5, 0, 3, 0, 0]);
  const ENDPOINT_BITS = new Int32Array([8, 6, 5, 7, 5, 4, 6, 4, 3, 5, 3, 2, 4, 2, 1, 3, 1, 2, 1]);
  function reverseBits8(c, bits) {
    return BIT_REVERSE[c] >>> (8 - bits);
  }
  function reverseBits64(d, bits) {
    const ret =
      (BigInt(BIT_REVERSE[Number(d & 0xffn)]) << 56n) |
      (BigInt(BIT_REVERSE[Number((d >> 8n) & 0xffn)]) << 48n) |
      (BigInt(BIT_REVERSE[Number((d >> 16n) & 0xffn)]) << 40n) |
      (BigInt(BIT_REVERSE[Number((d >> 24n) & 0xffn)]) << 32n) |
      (BigInt(BIT_REVERSE[Number((d >> 32n) & 0xffn)]) << 24n) |
      (BigInt(BIT_REVERSE[Number((d >> 40n) & 0xffn)]) << 16n) |
      (BigInt(BIT_REVERSE[Number((d >> 48n) & 0xffn)]) << 8n) |
      BigInt(BIT_REVERSE[Number((d >> 56n) & 0xffn)]);
    return ret >> (64n - BigInt(bits));
  }
  function readUint16(ptr) {
    return ((ptr[1] << 8) | ptr[0]) & 0xffff;
  }
  function transferBitsSigned(v, a, b) {
    v[b] = (v[b] >> 1) | (v[a] & 0x80);
    v[a] = (v[a] >> 1) & 0x3f;
    if ((v[a] & 0x20) !== 0) v[a] -= 0x40;
  }
  function setEndpoint(e, r1, g1, b1, a1, r2, g2, b2, a2) {
    e[0] = r1;
    e[1] = g1;
    e[2] = b1;
    e[3] = a1;
    e[4] = r2;
    e[5] = g2;
    e[6] = b2;
    e[7] = a2;
  }
  function setEndpointClamp(e, r1, g1, b1, a1, r2, g2, b2, a2) {
    e[0] = clamp(r1, 0, 255);
    e[1] = clamp(g1, 0, 255);
    e[2] = clamp(b1, 0, 255);
    e[3] = clamp(a1, 0, 255);
    e[4] = clamp(r2, 0, 255);
    e[5] = clamp(g2, 0, 255);
    e[6] = clamp(b2, 0, 255);
    e[7] = clamp(a2, 0, 255);
  }
  function setEndpointBlue(e, r1, g1, b1, a1, r2, g2, b2, a2) {
    e[0] = (r1 + b1) >> 1;
    e[1] = (g1 + b1) >> 1;
    e[2] = b1;
    e[3] = a1;
    e[4] = (r2 + b2) >> 1;
    e[5] = (g2 + b2) >> 1;
    e[6] = b2;
    e[7] = a2;
  }
  function setEndpointBlueClamp(e, r1, g1, b1, a1, r2, g2, b2, a2) {
    e[0] = clamp((r1 + b1) >> 1, 0, 255);
    e[1] = clamp((g1 + b1) >> 1, 0, 255);
    e[2] = clamp(b1, 0, 255);
    e[3] = clamp(a1, 0, 255);
    e[4] = clamp((r2 + b2) >> 1, 0, 255);
    e[5] = clamp((g2 + b2) >> 1, 0, 255);
    e[6] = clamp(b2, 0, 255);
    e[7] = clamp(a2, 0, 255);
  }
  function setEndpointHdr(e, r1, g1, b1, a1, r2, g2, b2, a2) {
    e[0] = r1;
    e[1] = g1;
    e[2] = b1;
    e[3] = a1;
    e[4] = r2;
    e[5] = g2;
    e[6] = b2;
    e[7] = a2;
  }
  function setEndpointHdrClamp(e, r1, g1, b1, a1, r2, g2, b2, a2) {
    e[0] = clamp(r1, 0, 0xfff);
    e[1] = clamp(g1, 0, 0xfff);
    e[2] = clamp(b1, 0, 0xfff);
    e[3] = clamp(a1, 0, 0xfff);
    e[4] = clamp(r2, 0, 0xfff);
    e[5] = clamp(g2, 0, 0xfff);
    e[6] = clamp(b2, 0, 0xfff);
    e[7] = clamp(a2, 0, 0xfff);
  }
  function lerpChannel(v0, v1, weight) {
    return (
      Math.floor(
        (((((v0 << 8) | v0) * (64 - weight) + ((v1 << 8) | v1) * weight + 32) >> 6) * 255 + 32768) / 65536
      ) & 0xff
    );
  }
  function lerpChannelHdr(v0, v1, weight) {
    let c = (((v0 << 4) * (64 - weight) + (v1 << 4) * weight + 32) >> 6) & 0xffff;
    let m = new Uint16Array([c & 0x7ff]);
    if (m[0] < 512) m[0] *= 3;
    else if (m[0] < 1536) m[0] = 4 * m[0] - 512;
    else m[0] = 5 * m[0] - 2048;
    let f = halfToFloat(((c >> 1) & 0x7c00) | (m[0] >> 3));
    return Number.isFinite(f) ? clamp(Math.round(f * 255.0), 0, 255) : 255;
  }
  function floatToByte(f) {
    return clamp(Math.round(f * 255.0), 0.0, 255.0);
  }
  function halfToByte(ptr) {
    return floatToByte(halfToFloat(((ptr[1] << 8) | ptr[0]) & 0xffff));
  }
  function readBitsBig(bytes, bit, len) {
    let value = 0n,
      bitPos = bit;
    for (let i = 0; i < len;) {
      const bitOffset = bitPos & 7,
        currentByte = bytes[bitPos >> 3];
      const read = Math.min(len - i, 8 - bitOffset),
        mask = ~(0xff << read);
      value |= BigInt((currentByte >> bitOffset) & mask) << BigInt(i);
      bitPos += read;
      i += read;
    }
    return value;
  }
  function readBits(bytes, bitOffset, numBits) {
    let value = 0,
      bitPos = bitOffset;
    for (let i = 0; i < numBits;) {
      const bo = bitPos & 7,
        currentByte = bytes[bitPos >> 3];
      const read = Math.min(numBits - i, 8 - bo),
        mask = ~(0xff << read);
      value |= ((currentByte >> bo) & mask) << i;
      bitPos += read;
      i += read;
    }
    return value >>> 0;
  }
  function createBlock() {
    return {
      blockWidth: 0,
      blockHeight: 0,
      width: 0,
      height: 0,
      partitionCount: 0,
      dualPlane: false,
      planeSelector: 0,
      weightRange: 0,
      weightCount: 0,
      cem: new Int32Array(4),
      cemRange: 0,
      endpointValueCount: 0,
      endpoints: Array.from({ length: 4 }, () => new Int32Array(8)),
      weights: Array.from({ length: 144 }, () => new Int32Array(2)),
      partition: new Int32Array(144),
    };
  }
  const ASTC_TRITS_TABLE = [
    new Int32Array([
      0, 1, 2, 0, 0, 1, 2, 1, 0, 1, 2, 2, 0, 1, 2, 2, 0, 1, 2, 0, 0, 1, 2, 1, 0, 1, 2, 2, 0, 1, 2, 0, 0, 1, 2,
      0, 0, 1, 2, 1, 0, 1, 2, 2, 0, 1, 2, 2, 0, 1, 2, 0, 0, 1, 2, 1, 0, 1, 2, 2, 0, 1, 2, 1, 0, 1, 2, 0, 0, 1,
      2, 1, 0, 1, 2, 2, 0, 1, 2, 2, 0, 1, 2, 0, 0, 1, 2, 1, 0, 1, 2, 2, 0, 1, 2, 2, 0, 1, 2, 0, 0, 1, 2, 1, 0,
      1, 2, 2, 0, 1, 2, 2, 0, 1, 2, 0, 0, 1, 2, 1, 0, 1, 2, 2, 0, 1, 2, 2, 0, 1, 2, 0, 0, 1, 2, 1, 0, 1, 2, 2,
      0, 1, 2, 2, 0, 1, 2, 0, 0, 1, 2, 1, 0, 1, 2, 2, 0, 1, 2, 0, 0, 1, 2, 0, 0, 1, 2, 1, 0, 1, 2, 2, 0, 1, 2,
      2, 0, 1, 2, 0, 0, 1, 2, 1, 0, 1, 2, 2, 0, 1, 2, 1, 0, 1, 2, 0, 0, 1, 2, 1, 0, 1, 2, 2, 0, 1, 2, 2, 0, 1,
      2, 0, 0, 1, 2, 1, 0, 1, 2, 2, 0, 1, 2, 2, 0, 1, 2, 0, 0, 1, 2, 1, 0, 1, 2, 2, 0, 1, 2, 2, 0, 1, 2, 0, 0,
      1, 2, 1, 0, 1, 2, 2, 0, 1, 2, 2,
    ]),
    new Int32Array([
      0, 0, 0, 0, 1, 1, 1, 0, 2, 2, 2, 0, 2, 2, 2, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 1, 0, 0, 0, 0, 0, 0, 0,
      0, 1, 1, 1, 0, 2, 2, 2, 0, 2, 2, 2, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 1, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1,
      1, 0, 2, 2, 2, 0, 2, 2, 2, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 1, 2, 2, 2, 0, 0, 0, 0, 0, 1, 1, 1, 0, 2,
      2, 2, 0, 2, 2, 2, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 1, 2, 2, 2, 0, 0, 0, 0, 0, 1, 1, 1, 0, 2, 2, 2, 0,
      2, 2, 2, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 1, 0, 2, 2, 2, 0, 2, 2, 2,
      0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 2, 2, 2, 0, 2, 2, 2, 0, 0, 0,
      0, 1, 1, 1, 1, 1, 2, 2, 2, 1, 2, 2, 2, 1, 0, 0, 0, 0, 1, 1, 1, 0, 2, 2, 2, 0, 2, 2, 2, 0, 0, 0, 0, 1, 1,
      1, 1, 1, 2, 2, 2, 1, 2, 2, 2, 1,
    ]),
    new Int32Array([
      0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 2, 2, 2, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 0, 0, 0, 2, 0, 0, 0,
      2, 0, 0, 0, 2, 0, 0, 0, 2, 2, 2, 2, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0,
      0, 2, 0, 0, 0, 2, 2, 2, 2, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0,
      0, 0, 2, 2, 2, 2, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 2, 2, 2, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2,
      2, 2, 2, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 2, 2, 2,
      2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 2, 2, 2, 2, 1, 1,
      1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 2, 2, 2, 2, 1, 1, 1, 2, 1,
      1, 1, 2, 1, 1, 1, 2, 2, 2, 2, 2,
    ]),
    new Int32Array([
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 2, 2, 2, 1, 1, 1,
      1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
      2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 2, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
      1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
      2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
      1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2,
    ]),
    new Int32Array([
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 2, 2, 2, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 2, 2, 2, 0, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
      2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
      1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
      1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
      1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
      2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
    ]),
  ];
  const ASTC_QUINTS_TABLE = [
    new Int32Array([
      0, 1, 2, 3, 4, 0, 4, 4, 0, 1, 2, 3, 4, 1, 4, 4, 0, 1, 2, 3, 4, 2, 4, 4, 0, 1, 2, 3, 4, 3, 4, 4, 0, 1, 2,
      3, 4, 0, 4, 0, 0, 1, 2, 3, 4, 1, 4, 1, 0, 1, 2, 3, 4, 2, 4, 2, 0, 1, 2, 3, 4, 3, 4, 3, 0, 1, 2, 3, 4, 0,
      2, 3, 0, 1, 2, 3, 4, 1, 2, 3, 0, 1, 2, 3, 4, 2, 2, 3, 0, 1, 2, 3, 4, 3, 2, 3, 0, 1, 2, 3, 4, 0, 0, 1, 0,
      1, 2, 3, 4, 1, 0, 1, 0, 1, 2, 3, 4, 2, 0, 1, 0, 1, 2, 3, 4, 3, 0, 1,
    ]),
    new Int32Array([
      0, 0, 0, 0, 0, 4, 4, 4, 1, 1, 1, 1, 1, 4, 4, 4, 2, 2, 2, 2, 2, 4, 4, 4, 3, 3, 3, 3, 3, 4, 4, 4, 0, 0, 0,
      0, 0, 4, 0, 4, 1, 1, 1, 1, 1, 4, 1, 4, 2, 2, 2, 2, 2, 4, 2, 4, 3, 3, 3, 3, 3, 4, 3, 4, 0, 0, 0, 0, 0, 4,
      0, 0, 1, 1, 1, 1, 1, 4, 1, 1, 2, 2, 2, 2, 2, 4, 2, 2, 3, 3, 3, 3, 3, 4, 3, 3, 0, 0, 0, 0, 0, 4, 0, 0, 1,
      1, 1, 1, 1, 4, 1, 1, 2, 2, 2, 2, 2, 4, 2, 2, 3, 3, 3, 3, 3, 4, 3, 3,
    ]),
    new Int32Array([
      0, 0, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 1, 4, 0, 0, 0, 0, 0, 0, 2, 4, 0, 0, 0, 0, 0, 0, 3, 4, 1, 1, 1,
      1, 1, 1, 4, 4, 1, 1, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 1, 1, 4, 4, 1, 1, 1, 1, 1, 1, 4, 4, 2, 2, 2, 2, 2, 2,
      4, 4, 2, 2, 2, 2, 2, 2, 4, 4, 2, 2, 2, 2, 2, 2, 4, 4, 2, 2, 2, 2, 2, 2, 4, 4, 3, 3, 3, 3, 3, 3, 4, 4, 3,
      3, 3, 3, 3, 3, 4, 4, 3, 3, 3, 3, 3, 3, 4, 4, 3, 3, 3, 3, 3, 3, 4, 4,
    ]),
  ];
  function decodeIntegerSequence(bytes, offset, a, b, count, reverse, out) {
    const TRIT_BIT_OFFSET = new Int32Array([0, 2, 4, 5, 7]);
    const QUINT_BIT_OFFSET = new Int32Array([0, 3, 5]);
    const tritTable = ASTC_TRITS_TABLE;
    const quintTable = ASTC_QUINTS_TABLE;
    if (count <= 0) return;
    let n = 0;
    if (a === 3) {
      const mask = (1 << b) - 1;
      const groupCount = Math.floor((count + 4) / 5);
      const lastGroupCount = ((count + 4) % 5) + 1;
      const groupBits = 8 + 5 * b;
      const lastGroupBits = Math.floor((groupBits * lastGroupCount + 4) / 5);
      if (reverse) {
        for (let i = 0, p = offset; i < groupCount; i++, p -= groupBits) {
          const curBits = i < groupCount - 1 ? groupBits : lastGroupBits;
          const d = reverseBits64(readBitsBig(bytes, p - curBits, curBits), curBits);
          const x =
            ((d >> BigInt(b)) & 3n) |
            ((d >> (BigInt(b) * 2n)) & 0xcn) |
            ((d >> (BigInt(b) * 3n)) & 0x10n) |
            ((d >> (BigInt(b) * 4n)) & 0x60n) |
            ((d >> (BigInt(b) * 5n)) & 0x80n);
          for (let j = 0; j < 5 && n < count; j++, n++) {
            out[n].bits = Number(d >> BigInt(TRIT_BIT_OFFSET[j] + b * j)) & mask;
            out[n].digit = tritTable[j][Number(x)];
          }
        }
      } else {
        for (let i = 0, p = offset; i < groupCount; i++, p += groupBits) {
          const curBits = i < groupCount - 1 ? groupBits : lastGroupBits;
          const d = readBitsBig(bytes, p, curBits);
          const x =
            ((d >> BigInt(b)) & 3n) |
            ((d >> (BigInt(b) * 2n)) & 0xcn) |
            ((d >> (BigInt(b) * 3n)) & 0x10n) |
            ((d >> (BigInt(b) * 4n)) & 0x60n) |
            ((d >> (BigInt(b) * 5n)) & 0x80n);
          for (let j = 0; j < 5 && n < count; j++, n++) {
            out[n].bits = Number(d >> BigInt(TRIT_BIT_OFFSET[j] + b * j)) & mask;
            out[n].digit = tritTable[j][Number(x)];
          }
        }
      }
    } else if (a === 5) {
      const mask = (1 << b) - 1;
      const groupCount = Math.floor((count + 2) / 3);
      const lastGroupCount = ((count + 2) % 3) + 1;
      const groupBits = 7 + 3 * b;
      const lastGroupBits = Math.floor((groupBits * lastGroupCount + 2) / 3);
      if (reverse) {
        for (let i = 0, p = offset; i < groupCount; i++, p -= groupBits) {
          const curBits = i < groupCount - 1 ? groupBits : lastGroupBits;
          const d = reverseBits64(readBitsBig(bytes, p - curBits, curBits), curBits);
          const x =
            ((d >> BigInt(b)) & 7n) | ((d >> (BigInt(b) * 2n)) & 0x18n) | ((d >> (BigInt(b) * 3n)) & 0x60n);
          for (let j = 0; j < 3 && n < count; j++, n++) {
            out[n].bits = Number(d >> BigInt(QUINT_BIT_OFFSET[j] + b * j)) & mask;
            out[n].digit = quintTable[j][Number(x)];
          }
        }
      } else {
        for (let i = 0, p = offset; i < groupCount; i++, p += groupBits) {
          const d = readBitsBig(bytes, p, i < groupCount - 1 ? groupBits : lastGroupBits);
          const x =
            ((d >> BigInt(b)) & 7n) | ((d >> (BigInt(b) * 2n)) & 0x18n) | ((d >> (BigInt(b) * 3n)) & 0x60n);
          for (let j = 0; j < 3 && n < count; j++, n++) {
            out[n].bits = Number(d >> BigInt(QUINT_BIT_OFFSET[j] + b * j)) & mask;
            out[n].digit = quintTable[j][Number(x)];
          }
        }
      }
    } else {
      if (reverse) {
        for (let p = offset - b; n < count; n++, p -= b) {
          out[n].bits = reverseBits8(readBits(bytes, p, b), b);
          out[n].digit = 0;
        }
      } else {
        for (let p = offset; n < count; n++, p += b) {
          out[n].bits = readBits(bytes, p, b);
          out[n].digit = 0;
        }
      }
    }
  }
  function decodeEndpointsHdr7(endpoints, v) {
    let modeVal = ((v[2] >> 4) & 0x8) | ((v[1] >> 5) & 0x4) | (v[0] >> 6);
    let majorComponent = (modeVal & 0xc) !== 0xc ? modeVal >> 2 : modeVal !== 0xf ? modeVal & 3 : 0;
    let mode = (modeVal & 0xc) !== 0xc ? modeVal & 3 : modeVal !== 0xf ? 4 : 5;
    let c = new Int32Array([v[0] & 0x3f, v[1] & 0x1f, v[2] & 0x1f, v[3] & 0x1f]);
    switch (mode) {
      case 0:
        c[3] |= v[3] & 0x60;
        c[0] |= (v[3] >> 1) & 0x40;
        c[0] |= (v[2] << 1) & 0x80;
        c[0] |= (v[1] << 3) & 0x300;
        c[0] |= (v[2] << 5) & 0x400;
        c[0] <<= 1;
        c[1] <<= 1;
        c[2] <<= 1;
        c[3] <<= 1;
        break;
      case 1:
        c[1] |= v[1] & 0x20;
        c[2] |= v[2] & 0x20;
        c[0] |= (v[3] >> 1) & 0x40;
        c[0] |= (v[2] << 1) & 0x80;
        c[0] |= (v[1] << 2) & 0x100;
        c[0] |= (v[3] << 4) & 0x600;
        c[0] <<= 1;
        c[1] <<= 1;
        c[2] <<= 1;
        c[3] <<= 1;
        break;
      case 2:
        c[3] |= v[3] & 0xe0;
        c[0] |= (v[2] << 1) & 0xc0;
        c[0] |= (v[1] << 3) & 0x300;
        c[0] <<= 2;
        c[1] <<= 2;
        c[2] <<= 2;
        c[3] <<= 2;
        break;
      case 3:
        c[1] |= v[1] & 0x20;
        c[2] |= v[2] & 0x20;
        c[3] |= v[3] & 0x60;
        c[0] |= (v[3] >> 1) & 0x40;
        c[0] |= (v[2] << 1) & 0x80;
        c[0] |= (v[1] << 2) & 0x100;
        c[0] <<= 3;
        c[1] <<= 3;
        c[2] <<= 3;
        c[3] <<= 3;
        break;
      case 4:
        c[1] |= v[1] & 0x60;
        c[2] |= v[2] & 0x60;
        c[3] |= v[3] & 0x20;
        c[0] |= (v[3] >> 1) & 0x40;
        c[0] |= (v[3] << 1) & 0x80;
        c[0] <<= 4;
        c[1] <<= 4;
        c[2] <<= 4;
        c[3] <<= 4;
        break;
      case 5:
        c[1] |= v[1] & 0x60;
        c[2] |= v[2] & 0x60;
        c[3] |= v[3] & 0x60;
        c[0] |= (v[3] >> 1) & 0x40;
        c[0] <<= 5;
        c[1] <<= 5;
        c[2] <<= 5;
        c[3] <<= 5;
        break;
    }
    if (mode !== 5) {
      c[1] = c[0] - c[1];
      c[2] = c[0] - c[2];
    }
    switch (majorComponent) {
      case 1:
        setEndpointHdrClamp(endpoints, c[1] - c[3], c[0] - c[3], c[2] - c[3], 0x780, c[1], c[0], c[2], 0x780);
        break;
      case 2:
        setEndpointHdrClamp(endpoints, c[2] - c[3], c[1] - c[3], c[0] - c[3], 0x780, c[2], c[1], c[0], 0x780);
        break;
      default:
        setEndpointHdrClamp(endpoints, c[0] - c[3], c[1] - c[3], c[2] - c[3], 0x780, c[0], c[1], c[2], 0x780);
        break;
    }
  }
  function decodeEndpointsHdr11(endpoints, v, alpha1, alpha2) {
    let majorComponent = (v[4] >> 7) | ((v[5] >> 6) & 2);
    if (majorComponent === 3) {
      setEndpointHdr(
        endpoints,
        v[0] << 4,
        v[2] << 4,
        (v[4] << 5) & 0xfe0,
        alpha1,
        v[1] << 4,
        v[3] << 4,
        (v[5] << 5) & 0xfe0,
        alpha2
      );
      return;
    }
    let mode = (v[1] >> 7) | ((v[2] >> 6) & 2) | ((v[3] >> 5) & 4);
    let va = v[0] | ((v[1] << 2) & 0x100);
    let vb0 = v[2] & 0x3f,
      vb1 = v[3] & 0x3f,
      vc = v[1] & 0x3f,
      vd0,
      vd1;
    switch (mode) {
      case 0:
      case 2:
        vd0 = v[4] & 0x7f;
        if (vd0 & 0x40) vd0 |= 0xff80;
        vd1 = v[5] & 0x7f;
        if (vd1 & 0x40) vd1 |= 0xff80;
        break;
      case 1:
      case 3:
      case 5:
      case 7:
        vd0 = v[4] & 0x3f;
        if (vd0 & 0x20) vd0 |= 0xffc0;
        vd1 = v[5] & 0x3f;
        if (vd1 & 0x20) vd1 |= 0xffc0;
        break;
      default:
        vd0 = v[4] & 0x1f;
        if (vd0 & 0x10) vd0 |= 0xffe0;
        vd1 = v[5] & 0x1f;
        if (vd1 & 0x10) vd1 |= 0xffe0;
        break;
    }
    switch (mode) {
      case 0:
        vb0 |= v[2] & 0x40;
        vb1 |= v[3] & 0x40;
        break;
      case 1:
        vb0 |= v[2] & 0x40;
        vb1 |= v[3] & 0x40;
        vb0 |= (v[4] << 1) & 0x80;
        vb1 |= (v[5] << 1) & 0x80;
        break;
      case 2:
        va |= (v[2] << 3) & 0x200;
        vc |= v[3] & 0x40;
        break;
      case 3:
        va |= (v[4] << 3) & 0x200;
        vc |= v[5] & 0x40;
        vb0 |= v[2] & 0x40;
        vb1 |= v[3] & 0x40;
        break;
      case 4:
        va |= (v[4] << 4) & 0x200;
        va |= (v[5] << 5) & 0x400;
        vb0 |= v[2] & 0x40;
        vb1 |= v[3] & 0x40;
        vb0 |= (v[4] << 1) & 0x80;
        vb1 |= (v[5] << 1) & 0x80;
        break;
      case 5:
        va |= (v[2] << 3) & 0x200;
        va |= (v[3] << 4) & 0x400;
        vc |= v[5] & 0x40;
        vc |= (v[4] << 1) & 0x80;
        break;
      case 6:
        va |= (v[4] << 4) & 0x200;
        va |= (v[5] << 5) & 0x400;
        va |= (v[4] << 5) & 0x800;
        vc |= v[5] & 0x40;
        vb0 |= v[2] & 0x40;
        vb1 |= v[3] & 0x40;
        break;
      case 7:
        va |= (v[2] << 3) & 0x200;
        va |= (v[3] << 4) & 0x400;
        va |= (v[4] << 5) & 0x800;
        vc |= v[5] & 0x40;
        break;
    }
    let shift = (mode >> 1) ^ 3;
    va <<= shift;
    vb0 <<= shift;
    vb1 <<= shift;
    vc <<= shift;
    let mult = 1 << shift;
    vd0 *= mult;
    vd1 *= mult;
    switch (majorComponent) {
      case 1:
        setEndpointHdrClamp(
          endpoints,
          va - vb0 - vc - vd0,
          va - vc,
          va - vb1 - vc - vd1,
          alpha1,
          va - vb0,
          va,
          va - vb1,
          alpha2
        );
        break;
      case 2:
        setEndpointHdrClamp(
          endpoints,
          va - vb1 - vc - vd1,
          va - vb0 - vc - vd0,
          va - vc,
          alpha1,
          va - vb1,
          va - vb0,
          va,
          alpha2
        );
        break;
      default:
        setEndpointHdrClamp(
          endpoints,
          va - vc,
          va - vb0 - vc - vd0,
          va - vb1 - vc - vd1,
          alpha1,
          va,
          va - vb0,
          va - vb1,
          alpha2
        );
        break;
    }
  }
  function decodeEndpoints(bytes, block) {
    const tritTable = new Int32Array([0, 204, 93, 44, 22, 11, 5]);
    const quintTable = new Int32Array([0, 113, 54, 26, 13, 6]);
    let seq = Array.from({ length: 32 }, () => ({ bits: 0, digit: 0 }));
    let endpointValues = new Int32Array(32);
    decodeIntegerSequence(
      bytes,
      block.partitionCount === 1 ? 17 : 29,
      ENDPOINT_MODE[block.cemRange],
      ENDPOINT_BITS[block.cemRange],
      block.endpointValueCount,
      false,
      seq
    );
    switch (ENDPOINT_MODE[block.cemRange]) {
      case 3:
        for (
          let i = 0, b = 0, c = tritTable[ENDPOINT_BITS[block.cemRange]];
          i < block.endpointValueCount;
          i++
        ) {
          let a = (seq[i].bits & 1) * 0x1ff,
            x = seq[i].bits >> 1;
          switch (ENDPOINT_BITS[block.cemRange]) {
            case 1:
              b = 0;
              break;
            case 2:
              b = 0b100010110 * x;
              break;
            case 3:
              b = (x << 7) | (x << 2) | x;
              break;
            case 4:
              b = (x << 6) | x;
              break;
            case 5:
              b = (x << 5) | (x >> 2);
              break;
            case 6:
              b = (x << 4) | (x >> 4);
              break;
          }
          endpointValues[i] = (a & 0x80) | (((seq[i].digit * c + b) ^ a) >> 2);
        }
        break;
      case 5:
        for (
          let i = 0, b = 0, c = quintTable[ENDPOINT_BITS[block.cemRange]];
          i < block.endpointValueCount;
          i++
        ) {
          let a = (seq[i].bits & 1) * 0x1ff,
            x = seq[i].bits >> 1;
          switch (ENDPOINT_BITS[block.cemRange]) {
            case 1:
              b = 0;
              break;
            case 2:
              b = 0b100001100 * x;
              break;
            case 3:
              b = (x << 7) | (x << 1) | (x >> 1);
              break;
            case 4:
              b = (x << 6) | (x >> 1);
              break;
            case 5:
              b = (x << 5) | (x >> 3);
              break;
          }
          endpointValues[i] = (a & 0x80) | (((seq[i].digit * c + b) ^ a) >> 2);
        }
        break;
      default:
        switch (ENDPOINT_BITS[block.cemRange]) {
          case 1:
            for (let i = 0; i < block.endpointValueCount; i++) endpointValues[i] = seq[i].bits * 0xff;
            break;
          case 2:
            for (let i = 0; i < block.endpointValueCount; i++) endpointValues[i] = seq[i].bits * 0x55;
            break;
          case 3:
            for (let i = 0; i < block.endpointValueCount; i++)
              endpointValues[i] = (seq[i].bits << 5) | (seq[i].bits << 2) | (seq[i].bits >> 1);
            break;
          case 4:
            for (let i = 0; i < block.endpointValueCount; i++)
              endpointValues[i] = (seq[i].bits << 4) | seq[i].bits;
            break;
          case 5:
            for (let i = 0; i < block.endpointValueCount; i++)
              endpointValues[i] = (seq[i].bits << 3) | (seq[i].bits >> 2);
            break;
          case 6:
            for (let i = 0; i < block.endpointValueCount; i++)
              endpointValues[i] = (seq[i].bits << 2) | (seq[i].bits >> 4);
            break;
          case 7:
            for (let i = 0; i < block.endpointValueCount; i++)
              endpointValues[i] = (seq[i].bits << 1) | (seq[i].bits >> 6);
            break;
          case 8:
            for (let i = 0; i < block.endpointValueCount; i++) endpointValues[i] = seq[i].bits;
            break;
        }
    }
    let v = endpointValues;
    for (
      let cem = 0;
      cem < block.partitionCount;
      v = v.subarray((Math.floor(block.cem[cem] / 4) + 1) * 2), cem++
    ) {
      switch (block.cem[cem]) {
        case 0:
          setEndpoint(block.endpoints[cem], v[0], v[0], v[0], 255, v[1], v[1], v[1], 255);
          break;
        case 1:
          {
            let l0 = (v[0] >> 2) | (v[1] & 0xc0),
              l1 = clamp(l0 + (v[1] & 0x3f), 0, 255);
            setEndpoint(block.endpoints[cem], l0, l0, l0, 255, l1, l1, l1, 255);
          }
          break;
        case 2:
          {
            let y0, y1;
            if (v[0] <= v[1]) {
              y0 = v[0] << 4;
              y1 = v[1] << 4;
            } else {
              y0 = (v[1] << 4) + 8;
              y1 = (v[0] << 4) - 8;
            }
            setEndpointHdr(block.endpoints[cem], y0, y0, y0, 0x780, y1, y1, y1, 0x780);
          }
          break;
        case 3:
          {
            let y0, d;
            if (v[0] & 0x80) {
              y0 = ((v[1] & 0xe0) << 4) | ((v[0] & 0x7f) << 2);
              d = (v[1] & 0x1f) << 2;
            } else {
              y0 = ((v[1] & 0xf0) << 4) | ((v[0] & 0x7f) << 1);
              d = (v[1] & 0x0f) << 1;
            }
            let y1 = clamp(y0 + d, 0, 0xfff);
            setEndpointHdr(block.endpoints[cem], y0, y0, y0, 0x780, y1, y1, y1, 0x780);
          }
          break;
        case 4:
          setEndpoint(block.endpoints[cem], v[0], v[0], v[0], v[2], v[1], v[1], v[1], v[3]);
          break;
        case 5:
          transferBitsSigned(v, 1, 0);
          transferBitsSigned(v, 3, 2);
          v[1] += v[0];
          setEndpointClamp(block.endpoints[cem], v[0], v[0], v[0], v[2], v[1], v[1], v[1], v[2] + v[3]);
          break;
        case 6:
          setEndpoint(
            block.endpoints[cem],
            (v[0] * v[3]) >> 8,
            (v[1] * v[3]) >> 8,
            (v[2] * v[3]) >> 8,
            255,
            v[0],
            v[1],
            v[2],
            255
          );
          break;
        case 7:
          decodeEndpointsHdr7(block.endpoints[cem], v);
          break;
        case 8:
          if (v[0] + v[2] + v[4] <= v[1] + v[3] + v[5])
            setEndpoint(block.endpoints[cem], v[0], v[2], v[4], 255, v[1], v[3], v[5], 255);
          else setEndpointBlue(block.endpoints[cem], v[1], v[3], v[5], 255, v[0], v[2], v[4], 255);
          break;
        case 9:
          transferBitsSigned(v, 1, 0);
          transferBitsSigned(v, 3, 2);
          transferBitsSigned(v, 5, 4);
          if (v[1] + v[3] + v[5] >= 0)
            setEndpointClamp(
              block.endpoints[cem],
              v[0],
              v[2],
              v[4],
              255,
              v[0] + v[1],
              v[2] + v[3],
              v[4] + v[5],
              255
            );
          else
            setEndpointBlueClamp(
              block.endpoints[cem],
              v[0] + v[1],
              v[2] + v[3],
              v[4] + v[5],
              255,
              v[0],
              v[2],
              v[4],
              255
            );
          break;
        case 10:
          setEndpoint(
            block.endpoints[cem],
            (v[0] * v[3]) >> 8,
            (v[1] * v[3]) >> 8,
            (v[2] * v[3]) >> 8,
            v[4],
            v[0],
            v[1],
            v[2],
            v[5]
          );
          break;
        case 11:
          decodeEndpointsHdr11(block.endpoints[cem], v, 0x780, 0x780);
          break;
        case 12:
          if (v[0] + v[2] + v[4] <= v[1] + v[3] + v[5])
            setEndpoint(block.endpoints[cem], v[0], v[2], v[4], v[6], v[1], v[3], v[5], v[7]);
          else setEndpointBlue(block.endpoints[cem], v[1], v[3], v[5], v[7], v[0], v[2], v[4], v[6]);
          break;
        case 13:
          transferBitsSigned(v, 1, 0);
          transferBitsSigned(v, 3, 2);
          transferBitsSigned(v, 5, 4);
          transferBitsSigned(v, 7, 6);
          if (v[1] + v[3] + v[5] >= 0)
            setEndpointClamp(
              block.endpoints[cem],
              v[0],
              v[2],
              v[4],
              v[6],
              v[0] + v[1],
              v[2] + v[3],
              v[4] + v[5],
              v[6] + v[7]
            );
          else
            setEndpointBlueClamp(
              block.endpoints[cem],
              v[0] + v[1],
              v[2] + v[3],
              v[4] + v[5],
              v[6] + v[7],
              v[0],
              v[2],
              v[4],
              v[6]
            );
          break;
        case 14:
          decodeEndpointsHdr11(block.endpoints[cem], v, v[6], v[7]);
          break;
        case 15:
          {
            let mode = ((v[6] >> 7) & 1) | ((v[7] >> 6) & 2);
            v[6] &= 0x7f;
            v[7] &= 0x7f;
            if (mode === 3) {
              decodeEndpointsHdr11(block.endpoints[cem], v, v[6] << 5, v[7] << 5);
            } else {
              v[6] |= (v[7] << (mode + 1)) & 0x780;
              v[7] = ((v[7] & (0x3f >> mode)) ^ (0x20 >> mode)) - (0x20 >> mode);
              v[6] <<= 4 - mode;
              v[7] <<= 4 - mode;
              decodeEndpointsHdr11(block.endpoints[cem], v, v[6], clamp(v[6] + v[7], 0, 0xfff));
            }
          }
          break;
        default:
          throw new Error('Unsupported ASTC format');
      }
    }
  }
  function decodeBlockParams(bytes, block) {
    block.dualPlane = (bytes[1] & 4) !== 0;
    block.weightRange = ((bytes[0] >> 4) & 1) | ((bytes[1] << 2) & 8);
    if ((bytes[0] & 3) !== 0) {
      block.weightRange |= (bytes[0] << 1) & 6;
      switch (bytes[0] & 0xc) {
        case 0:
          block.gridWidth = ((readUint16(bytes) >> 7) & 3) + 4;
          block.gridHeight = ((bytes[0] >> 5) & 3) + 2;
          break;
        case 4:
          block.gridWidth = ((readUint16(bytes) >> 7) & 3) + 8;
          block.gridHeight = ((bytes[0] >> 5) & 3) + 2;
          break;
        case 8:
          block.gridWidth = ((bytes[0] >> 5) & 3) + 2;
          block.gridHeight = ((readUint16(bytes) >> 7) & 3) + 8;
          break;
        case 12:
          if ((bytes[1] & 1) !== 0) {
            block.gridWidth = ((bytes[0] >> 7) & 1) + 2;
            block.gridHeight = ((bytes[0] >> 5) & 3) + 2;
          } else {
            block.gridWidth = ((bytes[0] >> 5) & 3) + 2;
            block.gridHeight = ((bytes[0] >> 7) & 1) + 6;
          }
          break;
      }
    } else {
      block.weightRange |= (bytes[0] >> 1) & 6;
      switch (readUint16(bytes) & 0x180) {
        case 0:
          block.gridWidth = 12;
          block.gridHeight = ((bytes[0] >> 5) & 3) + 2;
          break;
        case 0x80:
          block.gridWidth = ((bytes[0] >> 5) & 3) + 2;
          block.gridHeight = 12;
          break;
        case 0x100:
          block.gridWidth = ((bytes[0] >> 5) & 3) + 6;
          block.gridHeight = ((bytes[1] >> 1) & 3) + 6;
          block.dualPlane = false;
          block.weightRange &= 7;
          break;
        case 0x180:
          block.gridWidth = (bytes[0] & 0x20) !== 0 ? 10 : 6;
          block.gridHeight = (bytes[0] & 0x20) !== 0 ? 6 : 10;
          break;
      }
    }
    block.partitionCount = ((bytes[1] >> 3) & 3) + 1;
    block.weightCount = block.gridWidth * block.gridHeight;
    if (block.dualPlane) block.weightCount *= 2;
    let configBits,
      cemBase = 0,
      weightBits;
    switch (WEIGHT_MODE[block.weightRange]) {
      case 3:
        weightBits = Math.floor(
          block.weightCount * WEIGHT_BITS[block.weightRange] + (block.weightCount * 8 + 4) / 5
        );
        break;
      case 5:
        weightBits = Math.floor(
          block.weightCount * WEIGHT_BITS[block.weightRange] + (block.weightCount * 7 + 2) / 3
        );
        break;
      default:
        weightBits = block.weightCount * WEIGHT_BITS[block.weightRange];
        break;
    }
    if (block.partitionCount === 1) {
      block.cem[0] = (readUint16(bytes.subarray(1)) >> 5) & 0xf;
      configBits = 17;
    } else {
      cemBase = (readUint16(bytes.subarray(2)) >> 7) & 3;
      if (cemBase === 0) {
        let cem = (bytes[3] >> 1) & 0xf;
        for (let dd = 0; dd < block.partitionCount; dd++) block.cem[dd] = cem;
        configBits = 29;
      } else {
        for (let i = 0; i < Number(block.partitionCount); i++)
          block.cem[i] = (((bytes[3] >> (i + 1)) & 1) + cemBase - 1) << 2;
        switch (block.partitionCount) {
          case 2:
            block.cem[0] |= (bytes[3] >> 3) & 3;
            block.cem[1] |= readBits(bytes, 126 - weightBits, 2);
            break;
          case 3:
            block.cem[0] |= (bytes[3] >> 4) & 1;
            block.cem[0] |= readBits(bytes, 122 - weightBits, 2) & 2;
            block.cem[1] |= readBits(bytes, 124 - weightBits, 2);
            block.cem[2] |= readBits(bytes, 126 - weightBits, 2);
            break;
          case 4:
            for (let xx = 0; xx < 4; xx++) block.cem[xx] |= readBits(bytes, 120 + xx * 2 - weightBits, 2);
            break;
        }
        configBits = 25 + block.partitionCount * 3;
      }
    }
    if (block.dualPlane) {
      configBits += 2;
      block.planeSelector = readBits(
        bytes,
        cemBase !== 0 ? 130 - weightBits - block.partitionCount * 3 : 126 - weightBits,
        2
      );
    }
    let remainBits = 128 - configBits - weightBits;
    block.endpointValueCount = 0;
    for (let i = 0; i < block.partitionCount; i++) block.endpointValueCount += ((block.cem[i] >> 1) & 6) + 2;
    let endpointBits;
    for (let i = 0; i < ENDPOINT_MODE.length; i++) {
      switch (ENDPOINT_MODE[i]) {
        case 3:
          endpointBits = Math.floor(
            block.endpointValueCount * ENDPOINT_BITS[i] + (block.endpointValueCount * 8 + 4) / 5
          );
          break;
        case 5:
          endpointBits = Math.floor(
            block.endpointValueCount * ENDPOINT_BITS[i] + (block.endpointValueCount * 7 + 2) / 3
          );
          break;
        default:
          endpointBits = block.endpointValueCount * ENDPOINT_BITS[i];
      }
      if (endpointBits <= remainBits) {
        block.cemRange = i;
        break;
      }
    }
  }
  function decodeWeights(bytes, block) {
    let seq = Array.from({ length: 128 }, () => ({ bits: 0, digit: 0 }));
    let weightValues = new Int32Array(128);
    decodeIntegerSequence(
      bytes,
      128,
      WEIGHT_MODE[block.weightRange],
      WEIGHT_BITS[block.weightRange],
      block.weightCount,
      true,
      seq
    );
    if (WEIGHT_MODE[block.weightRange] === 0) {
      switch (WEIGHT_BITS[block.weightRange]) {
        case 1:
          for (let i = 0; i < block.weightCount; i++) weightValues[i] = seq[i].bits !== 0 ? 63 : 0;
          break;
        case 2:
          for (let i = 0; i < block.weightCount; i++)
            weightValues[i] = (seq[i].bits << 4) | (seq[i].bits << 2) | seq[i].bits;
          break;
        case 3:
          for (let i = 0; i < block.weightCount; i++) weightValues[i] = (seq[i].bits << 3) | seq[i].bits;
          break;
        case 4:
          for (let i = 0; i < block.weightCount; i++)
            weightValues[i] = (seq[i].bits << 2) | (seq[i].bits >> 2);
          break;
        case 5:
          for (let i = 0; i < block.weightCount; i++)
            weightValues[i] = (seq[i].bits << 1) | (seq[i].bits >> 4);
          break;
        default:
          throw new Error('Unsupported ASTC format: ' + WEIGHT_BITS[block.weightRange]);
      }
      for (let i = 0; i < block.weightCount; i++) if (weightValues[i] > 32) weightValues[i] += 1;
    } else if (WEIGHT_BITS[block.weightRange] === 0) {
      let s = WEIGHT_MODE[block.weightRange] === 3 ? 32 : 16;
      for (let i = 0; i < block.weightCount; i++) weightValues[i] = seq[i].digit * s;
    } else {
      if (WEIGHT_MODE[block.weightRange] === 3) {
        switch (WEIGHT_BITS[block.weightRange]) {
          case 1:
            for (let i = 0; i < block.weightCount; i++) weightValues[i] = seq[i].digit * 50;
            break;
          case 2:
            for (let i = 0; i < block.weightCount; i++) {
              weightValues[i] = seq[i].digit * 23;
              if ((seq[i].bits & 2) !== 0) weightValues[i] += 0b1000101;
            }
            break;
          case 3:
            for (let i = 0; i < block.weightCount; i++)
              weightValues[i] = seq[i].digit * 11 + (((seq[i].bits << 4) | (seq[i].bits >> 1)) & 0b1100011);
            break;
          default:
            throw new Error('Unsupported ASTC format: ' + WEIGHT_BITS[block.weightRange]);
        }
      } else if (WEIGHT_MODE[block.weightRange] === 5) {
        switch (WEIGHT_BITS[block.weightRange]) {
          case 1:
            for (let i = 0; i < block.weightCount; i++) weightValues[i] = seq[i].digit * 28;
            break;
          case 2:
            for (let i = 0; i < block.weightCount; i++) {
              weightValues[i] = seq[i].digit * 13;
              if ((seq[i].bits & 2) !== 0) weightValues[i] += 0b1000010;
            }
            break;
          default:
            throw new Error('Unsupported ASTC format: ' + WEIGHT_BITS[block.weightRange]);
        }
      }
      for (let i = 0; i < block.weightCount; i++) {
        let a = (seq[i].bits & 1) * 0x7f;
        weightValues[i] = (a & 0x20) | ((weightValues[i] ^ a) >> 2);
        if (weightValues[i] > 32) weightValues[i] += 1;
      }
    }
    let scaleS = Math.floor((1024 + block.blockWidth / 2) / (block.blockWidth - 1));
    let scaleT = Math.floor((1024 + block.blockHeight / 2) / (block.blockHeight - 1));
    let pn = block.dualPlane ? 2 : 1;
    let i = 0;
    for (let t = 0; t < block.blockHeight; t++) {
      for (let s = 0; s < block.blockWidth; s++) {
        let gs = (scaleS * s * (block.gridWidth - 1) + 32) >> 6;
        let gt = (scaleT * t * (block.gridHeight - 1) + 32) >> 6;
        let fs = gs & 0xf,
          ft = gt & 0xf;
        let v = (gs >> 4) + (gt >> 4) * block.gridWidth;
        let w11 = (fs * ft + 8) >> 4,
          w10 = ft - w11,
          w01 = fs - w11,
          w00 = 16 - fs - ft + w11;
        for (let p = 0; p < pn; p++) {
          let p00 = weightValues[v * pn + p],
            p01 = weightValues[(v + 1) * pn + p],
            p10 = weightValues[(v + block.gridWidth) * pn + p],
            p11 = weightValues[(v + block.gridWidth + 1) * pn + p];
          block.weights[i][p] = (p00 * w00 + p01 * w01 + p10 * w10 + p11 * w11 + 8) >> 4;
        }
        i += 1;
      }
    }
  }
  function selectPartition(bytes, block) {
    let smallBlock = block.blockWidth * block.blockHeight < 31;
    let seed =
      ((bytes[3] & 0xff) << 24) | ((bytes[2] & 0xff) << 16) | ((bytes[1] & 0xff) << 8) | (bytes[0] & 0xff);
    seed = ((seed >> 13) & 0x3ff) | ((block.partitionCount - 1) << 10);
    let hash32 = new Uint32Array([seed]);
    hash32[0] ^= hash32[0] >>> 15;
    hash32[0] -= hash32[0] << 17;
    hash32[0] += hash32[0] << 7;
    hash32[0] += hash32[0] << 4;
    hash32[0] ^= hash32[0] >>> 5;
    hash32[0] += hash32[0] << 16;
    hash32[0] ^= hash32[0] >>> 7;
    hash32[0] ^= hash32[0] >>> 3;
    hash32[0] ^= hash32[0] << 6;
    hash32[0] ^= hash32[0] >>> 17;
    let hash = hash32[0];
    let seeds = new Int32Array(8);
    for (let i = 0; i < 8; i++) {
      let v = (hash >> (i * 4)) & 0xf;
      seeds[i] = v * v;
    }
    let shifts = new Int32Array([(seed & 2) !== 0 ? 4 : 5, block.partitionCount === 3 ? 6 : 5]);
    if ((seed & 1) !== 0) {
      for (let i = 0; i < 8; i++) seeds[i] >>= shifts[i % 2];
    } else {
      for (let i = 0; i < 8; i++) seeds[i] >>= shifts[1 - (i % 2)];
    }
    if (smallBlock) {
      for (let t = 0, i = 0; t < block.blockHeight; t++)
        for (let s = 0; s < block.blockWidth; s++, i++) {
          let x = s << 1,
            y = t << 1;
          let a = (seeds[0] * x + seeds[1] * y + (hash >> 14)) & 0x3f;
          let b = (seeds[2] * x + seeds[3] * y + (hash >> 10)) & 0x3f;
          let c = block.partitionCount < 3 ? 0 : (seeds[4] * x + seeds[5] * y + (hash >> 6)) & 0x3f;
          let d = block.partitionCount < 4 ? 0 : (seeds[6] * x + seeds[7] * y + (hash >> 2)) & 0x3f;
          block.partition[i] = a >= b && a >= c && a >= d ? 0 : b >= c && b >= d ? 1 : c >= d ? 2 : 3;
        }
    } else {
      for (let y = 0, i = 0; y < block.blockHeight; y++)
        for (let x = 0; x < block.blockWidth; x++, i++) {
          let a = (seeds[0] * x + seeds[1] * y + (hash >> 14)) & 0x3f;
          let b = (seeds[2] * x + seeds[3] * y + (hash >> 10)) & 0x3f;
          let c = block.partitionCount < 3 ? 0 : (seeds[4] * x + seeds[5] * y + (hash >> 6)) & 0x3f;
          let d = block.partitionCount < 4 ? 0 : (seeds[6] * x + seeds[7] * y + (hash >> 2)) & 0x3f;
          block.partition[i] = a >= b && a >= c && a >= d ? 0 : b >= c && b >= d ? 1 : c >= d ? 2 : 3;
        }
    }
  }
  const COLOR_LERP = [
    lerpChannel,
    lerpChannel,
    lerpChannelHdr,
    lerpChannelHdr,
    lerpChannel,
    lerpChannel,
    lerpChannel,
    lerpChannelHdr,
    lerpChannel,
    lerpChannel,
    lerpChannel,
    lerpChannelHdr,
    lerpChannel,
    lerpChannel,
    lerpChannelHdr,
    lerpChannelHdr,
  ];
  const ALPHA_LERP = [
    lerpChannel,
    lerpChannel,
    lerpChannelHdr,
    lerpChannelHdr,
    lerpChannel,
    lerpChannel,
    lerpChannel,
    lerpChannelHdr,
    lerpChannel,
    lerpChannel,
    lerpChannel,
    lerpChannelHdr,
    lerpChannel,
    lerpChannel,
    lerpChannel,
    lerpChannelHdr,
  ];
  function applyColors(block, out) {
    if (block.dualPlane) {
      let planeIndex = [0, 0, 0, 0];
      planeIndex[block.planeSelector] = 1;
      if (block.partitionCount > 1) {
        for (let i = 0; i < block.blockWidth * block.blockHeight; i++) {
          let p = block.partition[i],
            cemMode = block.cem[p];
          let r = COLOR_LERP[cemMode](
            block.endpoints[p][0],
            block.endpoints[p][4],
            block.weights[i][planeIndex[0]]
          );
          let g = COLOR_LERP[cemMode](
            block.endpoints[p][1],
            block.endpoints[p][5],
            block.weights[i][planeIndex[1]]
          );
          let b = COLOR_LERP[cemMode](
            block.endpoints[p][2],
            block.endpoints[p][6],
            block.weights[i][planeIndex[2]]
          );
          let a = ALPHA_LERP[cemMode](
            block.endpoints[p][3],
            block.endpoints[p][7],
            block.weights[i][planeIndex[3]]
          );
          out[i] = packRgba(r, g, b, a);
        }
      } else {
        for (let i = 0; i < block.blockWidth * block.blockHeight; i++) {
          let cemMode = block.cem[0];
          let r = COLOR_LERP[cemMode](
            block.endpoints[0][0],
            block.endpoints[0][4],
            block.weights[i][planeIndex[0]]
          );
          let g = COLOR_LERP[cemMode](
            block.endpoints[0][1],
            block.endpoints[0][5],
            block.weights[i][planeIndex[1]]
          );
          let b = COLOR_LERP[cemMode](
            block.endpoints[0][2],
            block.endpoints[0][6],
            block.weights[i][planeIndex[2]]
          );
          let a = ALPHA_LERP[cemMode](
            block.endpoints[0][3],
            block.endpoints[0][7],
            block.weights[i][planeIndex[3]]
          );
          out[i] = packRgba(r, g, b, a);
        }
      }
    } else if (block.partitionCount > 1) {
      for (let i = 0; i < block.blockWidth * block.blockHeight; i++) {
        let p = block.partition[i],
          cemMode = block.cem[p];
        let r = COLOR_LERP[cemMode](block.endpoints[p][0], block.endpoints[p][4], block.weights[i][0]);
        let g = COLOR_LERP[cemMode](block.endpoints[p][1], block.endpoints[p][5], block.weights[i][0]);
        let b = COLOR_LERP[cemMode](block.endpoints[p][2], block.endpoints[p][6], block.weights[i][0]);
        let a = ALPHA_LERP[cemMode](block.endpoints[p][3], block.endpoints[p][7], block.weights[i][0]);
        out[i] = packRgba(r, g, b, a);
      }
    } else {
      for (let i = 0; i < block.blockWidth * block.blockHeight; i++) {
        let cemMode = block.cem[0];
        let r = COLOR_LERP[cemMode](block.endpoints[0][0], block.endpoints[0][4], block.weights[i][0]);
        let g = COLOR_LERP[cemMode](block.endpoints[0][1], block.endpoints[0][5], block.weights[i][0]);
        let b = COLOR_LERP[cemMode](block.endpoints[0][2], block.endpoints[0][6], block.weights[i][0]);
        let a = ALPHA_LERP[cemMode](block.endpoints[0][3], block.endpoints[0][7], block.weights[i][0]);
        out[i] = packRgba(r, g, b, a);
      }
    }
  }
  function decodeBlock(bytes, blockWidth, blockHeight, out) {
    if (bytes[0] === 0xfc && (bytes[1] & 1) === 1) {
      let c;
      if ((bytes[1] & 2) !== 0)
        c = packRgba(
          halfToByte(bytes.subarray(8)),
          halfToByte(bytes.subarray(10)),
          halfToByte(bytes.subarray(12)),
          halfToByte(bytes.subarray(14))
        );
      else c = packRgba(bytes[9], bytes[11], bytes[13], bytes[15]);
      for (let i = 0; i < blockWidth * blockHeight; i++) out[i] = c;
    } else if (((bytes[0] & 0xc3) === 0xc0 && (bytes[1] & 1) === 1) || (bytes[0] & 0xf) === 0) {
      let c = packRgba(255, 0, 255, 255);
      for (let i = 0; i < blockWidth * blockHeight; i++) out[i] = c;
    } else {
      let block = createBlock();
      block.blockWidth = blockWidth;
      block.blockHeight = blockHeight;
      decodeBlockParams(bytes, block);
      decodeEndpoints(bytes, block);
      decodeWeights(bytes, block);
      if (block.partitionCount > 1) selectPartition(bytes, block);
      applyColors(block, out);
    }
  }
  function copyBlockToImage(bx, by, w, h, blockWidth, blockHeight, buffer, image) {
    let x = blockWidth * bx;
    let copyWidth = blockWidth * (bx + 1) > w ? w - blockWidth * bx : blockWidth;
    let startY = by * blockHeight;
    let copyHeight = blockHeight * (by + 1) > h ? h - startY : blockHeight;
    let rowStart = 0;
    for (let y = startY; y < startY + copyHeight; y++) {
      let imageOffset = y * w + x,
        bufferIndex = rowStart;
      for (let i = 0; i < copyWidth; i++) {
        image[imageOffset + i] = buffer[bufferIndex];
        bufferIndex++;
      }
      rowStart += blockWidth;
    }
  }
  function decodeAstc(src, width, height, blockWidth, blockHeight) {
    const blocksX = Math.floor((width + blockWidth - 1) / blockWidth);
    const blocksY = Math.floor((height + blockHeight - 1) / blockHeight);
    const BLOCK_BYTES = 16;
    const buffer = new Uint32Array(144);
    let byteOffset = 0;
    if (src.length < blocksX * blocksY * BLOCK_BYTES) throw new Error('ASTC source too short');
    let image = new Uint32Array(width * height);
    if (blockWidth * blockHeight > 144) throw new Error('ASTC block too big');
    for (let by = 0; by < blocksY; by++) {
      for (let bx = 0; bx < blocksX; bx++) {
        decodeBlock(src.subarray(byteOffset, byteOffset + BLOCK_BYTES), blockWidth, blockHeight, buffer);
        copyBlockToImage(bx, by, width, height, blockWidth, blockHeight, buffer, image);
        byteOffset += BLOCK_BYTES;
      }
    }
    return new Uint8Array(image.buffer);
  }
  return decodeAstc;
})();

function decodeKtx(bytes) {
  const raw = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (raw.length < 68) return null;
  for (let i = 0; i < 12; i++) if (raw[i] !== KTX_MAGIC[i]) return null;
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (dv.getUint32(12, true) !== 0x04030201) return null;
  const glInternalFormat = dv.getUint32(28, true);
  const width = dv.getUint32(36, true);
  const height = dv.getUint32(40, true);
  if (!width || !height) return null;
  const kvSize = dv.getUint32(60, true);
  let offset = 64 + kvSize;
  if (offset + 4 > raw.length) return null;
  const imageSize = dv.getUint32(offset, true);
  offset += 4;
  if (offset + imageSize > raw.length) return null;

  // ASTC：4x4 / 6x6，LDR 线性和 sRGB 各一种
  const astcFormat = ASTC_FORMAT_TABLE[glInternalFormat];
  if (astcFormat) {
    const { blockWidth, blockHeight, srgb } = astcFormat;
    try {
      const data = astcDecode(
        raw.subarray(offset, offset + imageSize),
        width,
        height,
        blockWidth,
        blockHeight
      );
      return { width, height, data, srgb };
    } catch {
      return null;
    }
  }

  // 未压缩 RGBA8 / RGB8（如 glaciersh.ktx）
  if (glInternalFormat === 0x8058 || glInternalFormat === 0x8c43) {
    if (imageSize < width * height * 4) return null;
    return {
      width,
      height,
      data: raw.slice(offset, offset + width * height * 4),
      srgb: glInternalFormat === 0x8c43,
    };
  }
  if (glInternalFormat === 0x8051 || glInternalFormat === 0x8c41) {
    // KTX 1 的未压缩像素行按 4 字节对齐，填充字节不是下一行的颜色。
    const stride = Math.ceil(width * 3 / 4) * 4;
    if (imageSize < stride * height) return null;
    const out = new Uint8Array(width * height * 4);
    for (let y = 0, j = 0; y < height; y++) {
      let i = offset + y * stride;
      for (let x = 0; x < width; x++, i += 3, j += 4) {
        out[j] = raw[i];
        out[j + 1] = raw[i + 1];
        out[j + 2] = raw[i + 2];
        out[j + 3] = 255;
      }
    }
    return { width, height, data: out, srgb: glInternalFormat === 0x8c41 };
  }

  const hasAlpha = glInternalFormat === GL_ETC2_RGBA || glInternalFormat === GL_ETC2_SRGBA;
  const isEtc2 = glInternalFormat === GL_ETC2_RGB || glInternalFormat === GL_ETC2_SRGB || hasAlpha;
  if (!isEtc2) return null; // 只软解 ETC2 系列

  const bxCount = Math.ceil(width / 4),
    byCount = Math.ceil(height / 4);
  if (imageSize < bxCount * byCount * (hasAlpha ? 16 : 8)) return null;
  const out = new Uint8Array(width * height * 4);
  const bdv = new DataView(raw.buffer, raw.byteOffset + offset, imageSize);
  let p = 0;
  for (let by = 0; by < byCount; by++) {
    for (let bx = 0; bx < bxCount; bx++) {
      let alpha = null;
      if (hasAlpha) {
        alpha = decodeEacBlock(bdv, p);
        p += 8;
      }
      decodeEtc2RgbBlock(bdv, p, out, width, height, bx, by);
      p += 8;
      if (alpha) {
        for (let i = 0; i < 16; i++) {
          const px = bx * 4 + (i >> 2),
            py = by * 4 + (i & 3);
          if (px >= width || py >= height) continue;
          out[(py * width + px) * 4 + 3] = alpha[i];
        }
      }
    }
  }
  return {
    width,
    height,
    data: out,
    srgb: glInternalFormat === GL_ETC2_SRGB || glInternalFormat === GL_ETC2_SRGBA,
  };
}

export { decodeKtx };
