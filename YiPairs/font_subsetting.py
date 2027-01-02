#!/usr/bin/env python3
"""
Font subsetting & emoji images

Emoji glyphs are CBDT color bitmaps, which Firefox cannot render as a font.
Extract them as WebP data URIs and emit one CSS background rule per emoji,
referenced in the page as <i class="e" data-e="🍎"></i>.

python3 font_subsetting.py [path/to/index.html] --nebulove /path/to/Nebulove.woff2 --emoji /path/to/Yomi-UI-Emoji.ttf

pip install fonttools brotli Pillow
"""
import argparse
import base64
import io
import re
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from PIL import Image

FONT_BLOCK_RE = re.compile(r'/\* FONT:(\w+) \*/.*?/\* /FONT:\1 \*/', re.S)


def parse_args():
    parser = argparse.ArgumentParser(description='Subset Nebulove and inline Yomi emoji as WebP images.')
    parser.add_argument('index', nargs='?', type=Path,
                        default=Path(__file__).with_name('index.html'),
                        help='HTML file to update (default: index.html next to this script)')
    parser.add_argument('--nebulove', required=True, type=Path, help='path to Nebulove.woff2 or Nebulove.ttf')
    parser.add_argument('--emoji', required=True, type=Path, help='path to Yomi-UI-Emoji.ttf')
    return parser.parse_args()


def subset(path, chars):
    with TTFont(path, recalcTimestamp=False) as font:
        cmap = set(font.getBestCmap() or {})
        used = [c for c in chars if ord(c) in cmap]
        subsetter = Subsetter(options=Options())
        subsetter.populate(text=''.join(used))
        subsetter.subset(font)
        font.flavor = 'woff2'
        out = io.BytesIO()
        font.save(out)
    data = out.getvalue()
    print(f'Nebulove: {len(used)} glyphs, {len(data) / 1024:.1f} KB')
    return data


def font_block(data):
    b64 = base64.b64encode(data).decode('ascii')
    return ("/* FONT:Nebulove */\n"
            "@font-face { font-family: 'Nebulove'; font-display: swap; "
            f'src: url("data:font/woff2;base64,{b64}") format("woff2"); }}\n'
            '/* /FONT:Nebulove */')


def emoji_block(path, chars):
    """Extract CBDT bitmaps and emit one WebP background-image rule per emoji."""
    rules, selectors, size = [], [], None
    with TTFont(path) as font:
        cmap = font.getBestCmap() or {}
        ppem = font['CBLC'].strikes[0].bitmapSizeTable.ppemY
        bitmaps = font['CBDT'].strikeData[0]
        for char in chars:
            code = ord(char)
            # Skip ordinary symbols and variation selectors.
            if code < 0x2600 or 0xFE00 <= code <= 0xFE0F or cmap.get(code) not in bitmaps:
                continue
            glyph = bitmaps[cmap[code]]
            glyph.decompile()
            if size is None:
                size = glyph.metrics
            out = io.BytesIO()
            with Image.open(io.BytesIO(glyph.imageData)) as image:
                image.convert('RGBA').save(out, 'WEBP', quality=90, method=6)
            b64 = base64.b64encode(out.getvalue()).decode('ascii')
            selector = f'.e[data-e="{char}"]'
            selectors.append(selector)
            rules.append(f'{selector} {{ background-image: url("data:image/webp;base64,{b64}"); }}')
    if not rules:
        raise SystemExit('Error: no emoji found in the page')
    em = f'{size.width / ppem:.4f}em'
    base = [f'.e {{ display: inline-block; width: {em}; height: {em}; '
            f'vertical-align: {(size.BearingY - size.height) / ppem:.4f}em; '
            'background: center / contain no-repeat; font-style: normal; }',
            '.e::before { content: attr(data-e); font-family: var(--emoji); line-height: 1; }']
    lines = base + rules + [','.join(f'{s}::before' for s in selectors) + ' { content: none; }']
    return '\n'.join(['/* FONT:Emoji */', *lines, '/* /FONT:Emoji */']), len(rules)


def main():
    args = parse_args()
    for label, path in (('Nebulove', args.nebulove), ('Emoji', args.emoji)):
        if not path.is_file():
            raise SystemExit(f'Error: {label} font not found: {path}')
    html = args.index.read_text(encoding='utf-8')
    for marker in ('/* FONT:Nebulove */', '/* FONT:Emoji */'):
        if marker not in html:
            raise SystemExit(f'Error: {marker} marker not found in {args.index}')

    # Reset embedded blocks before scanning so old data URIs do not affect the charset.
    html = FONT_BLOCK_RE.sub(lambda m: f'/* FONT:{m.group(1)} */', html)

    chars = set(html)
    for c in range(32, 127):            # full printable ASCII
        chars.add(chr(c))
    chars.update(['：', '，', '。', '！', '？', '；', '“', '”', '‘', '’',
                  '（', '）', '【', '】', '—', '…', '·', '《', '》', '×', '＝', '÷', '＋', '－'])
    chars -= {'\n', '\r', '\t'}
    chars = sorted(chars)
    print(f'charset: {len(chars)} unique chars')

    neb = subset(args.nebulove, chars)
    emoji_css, emoji_count = emoji_block(args.emoji, chars)

    html = html.replace('/* FONT:Nebulove */', font_block(neb), 1)
    html = html.replace('/* FONT:Emoji */', emoji_css, 1)
    args.index.write_text(html, encoding='utf-8')
    print(f'Yomi UI Emoji: {emoji_count} WebP images')
    print(f'{args.index} updated: {len(html.encode()) / 1024:.1f} KB')


if __name__ == '__main__':
    main()
