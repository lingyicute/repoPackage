#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""YiBonbon 字体子集化 & 内嵌（页面保持离线、无运行时网络请求）。

  pip install fonttools brotli
  python3 scripts/subset_font.py                      # 自动下载源字体并更新 index.html
  python3 scripts/subset_font.py --check              # 只报告，不写文件
  python3 scripts/subset_font.py --nebulove Nebulove.woff2 --emoji Yomi-UI-Emoji.ttf   # 使用本地字体

只保留页面真正会渲染的字符：
  · Nebulove —— 页面文本 + 可打印 ASCII + 常用中文标点
  · Yomi-UI-Emoji —— 页面里出现的 emoji 码点
子集以 base64 WOFF2 的形式写回 index.html 中带有 /* INLINE_FONTS */ 标记的 <style> 块。
"""
import argparse
import base64
import re
import sys
import tempfile
import urllib.request
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
CACHE = HERE / '.cache'
NEBULOVE_URL = 'https://raw.githubusercontent.com/lingyicute/Nebulove/main/Nebulove.woff2'
EMOJI_URL = 'https://raw.githubusercontent.com/lingyicute/Yomi-Android/main/assets/Yomi-UI-Emoji.ttf'
BLOCK_RE = re.compile(r'<style>\s*/\*\s*INLINE_FONTS\s*\*/.*?</style>', re.S)
# HTML / CSS / JS 注释；行尾注释不含引号才剔除，避免误删字符串里的 //
COMMENT_RE = re.compile(r'<!--.*?-->|/\*.*?\*/|(?<!\S)//[^\n\'"`]*$', re.S | re.M)
PUNCT = '：，。！？；‘’“”（）【】—…·《》×＝÷＋－、'


def fetch(url, name):
    CACHE.mkdir(exist_ok=True)
    target = CACHE / name
    if not target.exists():
        print(f'下载 {url}', file=sys.stderr)
        tmp = target.with_suffix(target.suffix + '.part')
        try:
            urllib.request.urlretrieve(url, tmp)
            tmp.replace(target)          # 原子落盘：下载中断时不会留下损坏的缓存文件
        finally:
            tmp.unlink(missing_ok=True)
    return target


def subset(src, text, out):
    # 沿用源字体的修改时间，字符不变时输出逐字节一致，CI 不会产生空更新
    font = TTFont(src, recalcTimestamp=False)
    try:
        subsetter = Subsetter(options=Options())
        subsetter.populate(text=text)
        subsetter.subset(font)
        font.flavor = 'woff2'
        font.save(out)
        print(f'{out.name}: {out.stat().st_size / 1024:.1f} KB, glyphs={font["maxp"].numGlyphs}')
    finally:
        font.close()
    return out


def b64(path):
    return base64.b64encode(path.read_bytes()).decode('ascii')


def visible_source(html):
    """统计字符时忽略已内嵌的 base64 字体块和不会渲染的注释。"""
    return COMMENT_RE.sub('', BLOCK_RE.sub('', html))


def is_emoji(ch):
    o = ord(ch)
    return o >= 0x1F000 or 0x2600 <= o <= 0x27BF or o in (0xFE0F, 0x200D, 0x2764)


def main():
    ap = argparse.ArgumentParser(description='Subset and inline the fonts used by YiBonbon.')
    ap.add_argument('index', nargs='?', type=Path, default=ROOT / 'index.html')
    ap.add_argument('--nebulove', type=Path, help='本地 Nebulove 字体（默认自动下载）')
    ap.add_argument('--emoji', type=Path, help='本地 Yomi-UI-Emoji 字体（默认自动下载）')
    ap.add_argument('--check', action='store_true', help='只报告字符集，不写文件')
    args = ap.parse_args()

    html = args.index.read_text(encoding='utf-8')
    if not BLOCK_RE.search(html):
        raise SystemExit(f'错误：{args.index} 中找不到 /* INLINE_FONTS */ 样式块')
    page = visible_source(html)

    chars = {c for c in page if not is_emoji(c)}
    chars.update(chr(c) for c in range(32, 127))
    chars.update(PUNCT)
    emoji = {c for c in page if is_emoji(c)}
    text = ''.join(sorted(chars))
    emoji_text = ''.join(sorted(emoji))
    print(f'Nebulove 字符数: {len(chars)}；emoji: {emoji_text or "（无）"}')
    if args.check:
        return

    neb_src = args.nebulove or fetch(NEBULOVE_URL, 'Nebulove.woff2')
    emo_src = args.emoji or fetch(EMOJI_URL, 'Yomi-UI-Emoji.ttf')
    with tempfile.TemporaryDirectory(prefix='yibonbon-fonts-') as tmp:
        tmp = Path(tmp)
        neb = subset(neb_src, text, tmp / 'Nebulove-subset.woff2')
        emo = subset(emo_src, emoji_text, tmp / 'Yomi-UI-Emoji-subset.woff2')
        css = f'''/* INLINE_FONTS */
@font-face {{
    font-family: 'Nebulove';
    src: url('data:font/woff2;charset=utf-8;base64,{b64(neb)}') format('woff2');
    font-weight: normal;
    font-style: normal;
    font-display: swap;
}}
@font-face {{
    font-family: 'Yomi-UI-Emoji';
    src: url('data:font/woff2;charset=utf-8;base64,{b64(emo)}') format('woff2');
    font-weight: normal;
    font-style: normal;
    font-display: swap;
}}'''
    new_block = '<style>\n' + css + '\n</style>'
    html, n = BLOCK_RE.subn(lambda m: new_block, html, count=1)
    if n != 1:
        raise SystemExit('错误：替换字体块失败')
    args.index.write_text(html, encoding='utf-8')
    print(f'{args.index} 已更新：{args.index.stat().st_size / 1024:.1f} KB')


if __name__ == '__main__':
    main()
