#!/usr/bin/env python3
"""把 Nebulove 子集与 Yomi UI Emoji 图片内嵌进 index.html（页面运行时零网络请求）。

Emoji 字体是 CBDT 彩色位图，Safari 等浏览器无法渲染，因此取出位图转成 WebP，
以 data URI 写进 CSS，页面用 <i class="e" data-e="🍉"></i> 引用。

  pip install -r requirements-dev.txt
  python3 scripts/subset_font.py                      # 下载完整字体并更新页面
  python3 scripts/subset_font.py --text F --emoji F   # 使用本地字体文件

改动界面文案或水果种类后请重新运行一次。
"""
import argparse
import base64
import io
import re
import tempfile
import urllib.request
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from PIL import Image

PAGE = Path(__file__).resolve().parent.parent / "index.html"
TEXT_URL = "https://raw.githubusercontent.com/lingyicute/Nebulove/main/Nebulove.woff2"
EMOJI_URL = "https://github.com/lingyicute/Yomi-Android/raw/HEAD/assets/Yomi-UI-Emoji.ttf"


def subset(path, chars):
    with TTFont(path, recalcTimestamp=False) as font:
        cmap = set(font.getBestCmap())
        used = [c for c in chars if ord(c) in cmap]
        subsetter = Subsetter(Options())
        subsetter.populate(text="".join(used))
        subsetter.subset(font)
        font.flavor = "woff2"
        out = io.BytesIO()
        font.save(out)
    return out.getvalue(), len(used)


def font_block(data):
    b64 = base64.b64encode(data).decode("ascii")
    return ("/* FONT:Nebulove */\n@font-face { font-family: 'Nebulove'; font-display: swap; "
            f'src: url("data:font/woff2;base64,{b64}") format("woff2"); }}\n/* /FONT:Nebulove */')


def emoji_block(path, chars):
    """每个 Emoji 生成一条背景图规则；没有收录的字符仍显示系统 Emoji。"""
    rules, selectors, size = [], [], None
    with TTFont(path) as font:
        cmap = font.getBestCmap()
        ppem = font["CBLC"].strikes[0].bitmapSizeTable.ppemY
        bitmaps = font["CBDT"].strikeData[0]
        for char in chars:
            # 跳过普通符号与变体选择符。
            if ord(char) < 0x2600 or 0xFE00 <= ord(char) <= 0xFE0F or cmap.get(ord(char)) not in bitmaps:
                continue
            glyph = bitmaps[cmap[ord(char)]]
            glyph.decompile()
            if size is None:
                size = glyph.metrics
            out = io.BytesIO()
            with Image.open(io.BytesIO(glyph.imageData)) as image:
                image.convert("RGBA").save(out, "WEBP", quality=90, method=6)
            b64 = base64.b64encode(out.getvalue()).decode("ascii")
            selector = f'.e[data-e="{char}"]'
            selectors.append(selector)
            rules.append(f'{selector} {{ background-image: url("data:image/webp;base64,{b64}"); }}')
    if not rules:
        raise SystemExit("页面里没有找到任何 Emoji")
    # 尺寸与基线沿用字体度量，font-size 的含义和使用字体时一致。
    em = f"{size.width / ppem:.4f}em"
    base = [f".e {{ display: inline-block; width: {em}; height: {em}; "
            f"vertical-align: {(size.BearingY - size.height) / ppem:.4f}em; "
            "background: center / contain no-repeat; font-style: normal; }",
            ".e::before { content: attr(data-e); font-family: var(--emoji); line-height: 1; }"]
    lines = base + rules + [",".join(f"{s}::before" for s in selectors) + " { content: none; }"]
    return "\n".join(["/* FONT:Emoji */", *lines, "/* /FONT:Emoji */"]), len(rules)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--text", help="本地 Nebulove 字体")
    parser.add_argument("--emoji", help="本地 Yomi UI Emoji 字体")
    args = parser.parse_args()

    html = PAGE.read_text(encoding="utf-8")
    # 先移除旧的内嵌块，避免把 base64 当成页面文字。
    html = re.sub(r"/\* FONT:(\w+) \*/.*?/\* /FONT:\1 \*/", r"/* FONT:\1 */", html, flags=re.S)
    ascii_chars = {chr(c) for c in range(32, 127)}
    chars = sorted((set(html) | ascii_chars | set("：，。！？“”（）…·×—、")) - set("\n\r\t"))

    with tempfile.TemporaryDirectory() as tmp:
        sources = []
        for name, local, url in (("Nebulove", args.text, TEXT_URL), ("Emoji", args.emoji, EMOJI_URL)):
            source = Path(local) if local else Path(tmp) / name
            if not local:
                print(f"下载 {url}")
                urllib.request.urlretrieve(url, source)
            sources.append(source)

        data, count = subset(sources[0], chars)
        html = html.replace("/* FONT:Nebulove */", font_block(data), 1)
        print(f"Nebulove: {count} 个字形，{len(data) / 1024:.1f} KB")
        block, count = emoji_block(sources[1], chars)
        html = html.replace("/* FONT:Emoji */", block, 1)
        print(f"Yomi UI Emoji: {count} 张图片，{len(block.encode()) / 1024:.1f} KB")

    PAGE.write_text(html, encoding="utf-8")
    print(f"index.html: {PAGE.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
