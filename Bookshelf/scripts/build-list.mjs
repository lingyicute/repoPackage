#!/usr/bin/env node
// 扫描仓库中形如 "书名 - 作者/" 的目录，生成带章节信息的 list.json。
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CH_RE = /\.(md|markdown|txt)$/i;
const COVER_RE = /^cover\.(jpe?g|png|webp)$/i;
const collator = new Intl.Collator('zh-Hans-CN', { numeric: true });

let old = [];
try { old = JSON.parse(readFileSync(join(root, 'list.json'), 'utf8')).books || []; } catch {}
const oldByDir = new Map(old.map(b => [b.dir || (b.authors ? `${b.title} - ${b.authors}` : b.title), b]));

const parseChapter = (file, i) => {
  const base = file.replace(CH_RE, '');
  const m = /^(\d+)[\s._、\-－—]*(.*)$/.exec(base);
  return { file, title: ((m ? m[2] : base).trim() || base), _n: m ? +m[1] : i + 1 };
};

const books = [];
for (const d of readdirSync(root, { withFileTypes: true })) {
  if (!d.isDirectory() || d.name.startsWith('.') || d.name === 'scripts' || d.name === 'node_modules') continue;
  const files = readdirSync(join(root, d.name)).filter(f => statSync(join(root, d.name, f)).isFile());
  const chapters = files.filter(f => CH_RE.test(f)).sort(collator.compare).map(parseChapter).map(({ file, title }) => ({ file, title }));
  if (!chapters.length) continue;
  const cover = files.find(f => COVER_RE.test(f));
  const i = d.name.lastIndexOf(' - ');
  const title = i > 0 ? d.name.slice(0, i) : d.name;
  const authors = i > 0 ? d.name.slice(i + 3) : '';
  const prev = oldByDir.get(d.name) || {};      // 保留手写字段（如 description）
  books.push({ ...prev, title, authors, dir: d.name, ...(cover ? { cover } : {}), chapters });
}
books.sort((a, b) => collator.compare(a.dir, b.dir));
writeFileSync(join(root, 'list.json'), JSON.stringify({ books }, null, 2) + '\n');
console.log(`list.json: ${books.length} book(s), ${books.reduce((n, b) => n + b.chapters.length, 0)} chapter(s)`);
