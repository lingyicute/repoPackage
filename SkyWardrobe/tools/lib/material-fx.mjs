// 按 shader 名和物品名还原游戏里的材质效果。原来这段逻辑每次换装都在浏览器里跑一遍，
// 现在在构建期算好，运行时只读 item.fx。
// 返回值只包含和默认值不同的字段（默认：不发光、不透明、不飘动）。

export function materialFx(item, slot) {
  const sh = String(item.shader || '');
  const name = String(item.label || item.name || '');
  const fx = {};
  const set = (emissive, opacity, extra = {}) => {
    fx.emissive = emissive;
    if (opacity < 1) { fx.opacity = opacity; fx.transparent = true; }
    Object.assign(fx, extra);
  };

  if (/GlitterAlpha|AlphaFullGlitter|GlitterAlphaRevamp|GlitterAlphaAttrib/.test(sh)) {
    const orange = /AP16OrangeLove/.test(name);
    set(orange ? 1.8 : 2.0, 0.6, orange ? { sparkle: true } : {});
  } else if (/Butterfly/.test(sh)) set(1.8, 0.55, { sparkle: true });
  else if (/OceanCaustics/.test(sh)) set(1.2, 0.88);
  else if (/Glitter/.test(sh)) set(1.4, 1);
  else if (/Glass/.test(sh)) set(1.6, 0.7);
  else if (/AlphaTest/.test(sh)) set(0.9, 1, { alphaTest: 0.5 });
  else if (/Translucent/.test(sh)) set(0.8, 0.55);
  else if (/Alpha/.test(sh)) set(1.1, 0.65);
  else if (/ElderMask/.test(sh)) set(1.1, 1);

  // 星月项链：深蓝星空 + 白色星点 + 流动光带
  if (/AP31Starry/.test(name)) set(2.0, 0.7, { sparkle: true, flowTrail: 1.4, flowSpeed: 1.2, flowColor: 0x8fd4ff });
  // 季节 16 元素蝶翼：shader 是普通 AvatarCham，只能按名字认
  if (/^Wing AP16(Fire|Water|Wind|Earth)$/.test(name)) set(1.8, 0.55, { sparkle: true });

  // 布料随风摆动
  if (!/None/.test(name)) {
    if (slot === 'wing') fx.clothWave = 0.14;
    else if (slot === 'hair') fx.clothWave = 0.06;
  }
  return Object.keys(fx).length ? fx : undefined;
}
