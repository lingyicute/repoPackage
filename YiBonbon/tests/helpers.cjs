'use strict';
const fs = require('fs');
const path = require('path');

const INDEX = path.resolve(__dirname, '..', 'index.html');

/** 从 index.html 中提取 @core 区块并执行，得到 Core（生成器 + 求解器）。 */
function loadCore() {
  const html = fs.readFileSync(INDEX, 'utf8');
  const a = html.indexOf('/* @core:start');
  const b = html.indexOf('/* @core:end */');
  if (a < 0 || b < 0) throw new Error('找不到 @core 区块');
  const src = html.slice(a, b) + '\nreturn Core;';
  return new Function(src)();
}

module.exports = { INDEX, loadCore };
