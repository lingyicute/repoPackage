#!/usr/bin/env node
/**
 * 重新生成 fonts/ 目录（阅读字体资源）。用法：  node scripts/build-fonts.mjs
 *
 * 字体来源
 *   黑体  Noto Sans SC            SIL OFL 1.1   npm: @fontsource/noto-sans-sc            (Regular 400，按 unicode-range 切片)
 *   宋体  Noto Serif SC           SIL OFL 1.1   npm: @fontsource/noto-serif-sc           (Regular 400，按 unicode-range 切片)
 *   楷体  LXGW WenKai Screen（霞鹜文楷 屏幕阅读版）  SIL OFL 1.1   npm: lxgw-wenkai-screen-webfont  (Regular，按 unicode-range 切片)
 *   Nebulove · 星念你            Nebulove Project Embedding Permission v1.0
 *         官方来源：https://github.com/lingyicute/Nebulove  /  https://nebulove.92li.uk
 *         本脚本只是原样下载官方 Nebulove.woff2（未做任何子集化），不会修改字形。
 *
 * 产物
 *   fonts/<dir>/manifest.json   { id, name, family, size, files: [{ f: 文件名, s: 字节数, r?: unicode-range }] }
 *   fonts/<dir>/*.woff2         字体（切片）文件
 *   fonts/<dir>/LICENSE.txt     对应的许可证
 * 前端（index.html）读取 manifest，带进度地下载全部切片，再用 FontFace + unicodeRange 注册。
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, existsSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'fonts');
const TMP = mkdtempSync(join(tmpdir(), 'reader-fonts-'));

const SOURCES = [
  { id: 'sans',  dir: 'noto-sans-sc',  name: '黑体', family: 'Noto Sans SC',       pkg: '@fontsource/noto-sans-sc',    css: '400.css',               license: 'LICENSE' },
  { id: 'serif', dir: 'noto-serif-sc', name: '宋体', family: 'Noto Serif SC',      pkg: '@fontsource/noto-serif-sc',   css: '400.css',               license: 'LICENSE' },
  { id: 'kai',   dir: 'lxgw-wenkai',   name: '楷体', family: 'LXGW WenKai Screen', pkg: 'lxgw-wenkai-screen-webfont',  css: 'lxgwwenkaiscreenr.css', license: 'OFL.txt' },
];

const sh = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim();

function fetchPackage(pkg) {
  const tgz = sh('npm', ['pack', pkg, '--silent'], TMP).split('\n').pop();
  const dir = join(TMP, pkg.replace(/[@/]/g, '_'));
  mkdirSync(dir, { recursive: true });
  sh('tar', ['xzf', join(TMP, tgz), '-C', dir, '--strip-components=1']);
  return dir;
}

const normRange = r => r.replace(/\s+/g, '').toLowerCase();

for (const s of SOURCES) {
  console.log(`→ ${s.name} ${s.family}`);
  const pkgDir = fetchPackage(s.pkg);
  const css = readFileSync(join(pkgDir, s.css), 'utf8');
  const out = join(OUT, s.dir);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  const files = [];
  for (const m of css.matchAll(/@font-face\s*{([^}]*)}/g)) {
    const body = m[1];
    const url = /url\(['"]?([^)'"]+\.woff2)['"]?\)/.exec(body)?.[1];
    const range = /unicode-range:\s*([^;}]+)/.exec(body)?.[1];
    if (!url || !range) continue;
    const src = join(pkgDir, url);
    if (!existsSync(src)) { console.warn('  缺少文件，跳过：', url); continue; }
    copyFileSync(src, join(out, basename(url)));
    files.push({ f: basename(url), s: statSync(src).size, r: normRange(range) });
  }
  copyFileSync(join(pkgDir, s.license), join(out, 'LICENSE.txt'));
  const size = files.reduce((a, f) => a + f.s, 0);
  writeFileSync(join(out, 'manifest.json'), JSON.stringify({ id: s.id, name: s.name, family: s.family, size, files }));
  console.log(`  ${files.length} 个切片，共 ${(size / 1048576).toFixed(2)} MiB`);
}

// ---- Nebulove：原样取自官方仓库，不做子集化 ----
{
  console.log('→ Nebulove');
  const RAW = 'https://raw.githubusercontent.com/lingyicute/Nebulove/main/';
  const out = join(OUT, 'nebulove');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const f of ['Nebulove.woff2', 'LICENSE']) {
    const res = await fetch(RAW + f);
    if (!res.ok) throw new Error(`下载 ${f} 失败：${res.status}`);
    writeFileSync(join(out, f === 'LICENSE' ? 'LICENSE.txt' : f), Buffer.from(await res.arrayBuffer()));
  }
  const size = statSync(join(out, 'Nebulove.woff2')).size;
  writeFileSync(join(out, 'manifest.json'), JSON.stringify({ id: 'nebulove', name: 'Nebulove', family: 'Nebulove', size, files: [{ f: 'Nebulove.woff2', s: size }] }));
  console.log(`  1 个文件，共 ${(size / 1048576).toFixed(2)} MiB`);
}

rmSync(TMP, { recursive: true, force: true });
console.log('完成。');
