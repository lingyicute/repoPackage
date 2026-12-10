#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""字体子集化 & 内嵌（页面保持离线、无运行时网络请求）。

  pip install fonttools brotli
  python3 scripts/subset_font.py                   # 自动下载字体并原地更新 index.html
  python3 scripts/subset_font.py --check           # 只报告，不写文件
  python3 scripts/subset_font.py --nebulove Nebulove.woff2 --emoji Yomi-UI-Emoji.ttf   # 使用本地字体

脚本会扫描页面里出现的全部字符（外加 ASCII 与常用中文标点），
为 Nebulove 与 Yomi UI Emoji 各自生成 woff2 子集，并以 base64 写回 <style> 内嵌字体块。
"""
import argparse
import base64
import re
import tempfile
import urllib.request
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
NEBULOVE_URL = 'https://raw.githubusercontent.com/lingyicute/Nebulove/main/Nebulove.woff2'
EMOJI_URL = 'https://raw.githubusercontent.com/lingyicute/Yomi-Android/main/assets/Yomi-UI-Emoji.ttf'
BLOCK_RE = re.compile(r'<style>\s*(?:/\*\s*INLINE_FONTS\s*\*/\s*)?@font-face.*?</style>', re.S)
PUNCT = '：，。！？；“”‘’（）【】—…·《》×＝÷＋－、→←↑↓'


def parse_args():
    p = argparse.ArgumentParser(description='Subset and inline the fonts used by YiSchulte.')
    p.add_argument('index', nargs='?', type=Path, default=HERE.parent / 'index.html')
    p.add_argument('--nebulove', type=Path, help='local Nebulove font (default: download)')
    p.add_argument('--emoji', type=Path, help='local Yomi-UI-Emoji font (default: download)')
    p.add_argument('--check', action='store_true', help='report only; do not write the page')
    return p.parse_args()


def fetch(path, url, tmp):
    if path:
        return path
    dest = tmp / url.rsplit('/', 1)[1]
    print(f'downloading {url}')
    urllib.request.urlretrieve(url, dest)
    return dest


def subset(src, text, out):
    font = TTFont(src)
    try:
        cmap = font.getBestCmap()
        missing = sorted({c for c in text if ord(c) not in cmap and c.strip()})
        s = Subsetter(options=Options())
        s.populate(text=text)
        s.subset(font)
        font.flavor = 'woff2'
        font.save(out)
        print(f'{out.name}: {out.stat().st_size / 1024:.1f} KB, glyphs={font["maxp"].numGlyphs}')
    finally:
        font.close()
    return missing


def b64(path):
    return base64.b64encode(path.read_bytes()).decode('ascii')


def main():
    args = parse_args()
    html = args.index.read_text(encoding='utf-8')
    if not BLOCK_RE.search(html):
        raise SystemExit(f'Error: inline-fonts <style> block not found in {args.index}')

    # 先剔除旧的字体块，避免 base64 数据污染字符集
    body = BLOCK_RE.sub('', html)
    chars = set(body) | {chr(c) for c in range(32, 127)} | set(PUNCT)
    chars = {c for c in chars if ord(c) >= 32}
    emoji = {c for c in chars if ord(c) >= 0x1F000 or 0x2600 <= ord(c) <= 0x27BF or ord(c) in (0xFE0F, 0x200D)}
    text = ''.join(sorted(chars - emoji))
    emoji_text = ''.join(sorted(emoji))
    print(f'Nebulove charset: {len(chars - emoji)} chars; emoji: {emoji_text!r}')

    with tempfile.TemporaryDirectory(prefix='yischulte-fonts-') as t:
        t = Path(t)
        neb_src = fetch(args.nebulove, NEBULOVE_URL, t)
        emo_src = fetch(args.emoji, EMOJI_URL, t)
        missing = subset(neb_src, text, t / 'Nebulove-subset.woff2')
        subset(emo_src, emoji_text, t / 'Yomi-UI-Emoji-subset.woff2')
        if missing:
            print('warning: glyphs missing from Nebulove (system fallback will be used):', ''.join(missing))
        if args.check:
            return
        css = f'''@font-face {{
    font-family: 'Nebulove';
    src: url('data:font/woff2;charset=utf-8;base64,{b64(t / "Nebulove-subset.woff2")}') format('woff2');
    font-weight: normal;
    font-style: normal;
    font-display: swap;
}}
@font-face {{
    font-family: 'Yomi-UI-Emoji';
    src: url('data:font/woff2;charset=utf-8;base64,{b64(t / "Yomi-UI-Emoji-subset.woff2")}') format('woff2');
    font-weight: normal;
    font-style: normal;
    font-display: swap;
}}'''
        block = '<style>\n/* INLINE_FONTS */\n' + css + '\n</style>'
        html = BLOCK_RE.sub(lambda m: block, html, count=1)
        args.index.write_text(html, encoding='utf-8')
        print(f'{args.index} updated: {args.index.stat().st_size / 1024:.1f} KB')


if __name__ == '__main__':
    main()
