#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""字体子集化 & 内嵌（页面保持离线、无运行时网络请求）。

把页面实际用到的字符从完整的 Nebulove（文字）与 Yomi UI Emoji（表情）里裁出来，
以 base64 WOFF2 的形式写回 index.html 里带 /* INLINE_FONTS */ 标记的 <style> 块。

  pip install fonttools brotli
  python3 scripts/subset_font.py                    # 自动下载完整字体并原地更新
  python3 scripts/subset_font.py --check            # 只报告，不写文件
  python3 scripts/subset_font.py --nebulove Nebulove.woff2 --emoji Yomi-UI-Emoji.ttf
"""
import argparse
import base64
import io
import re
import sys
import tempfile
import urllib.request
from pathlib import Path

NEBULOVE_URL = "https://raw.githubusercontent.com/lingyicute/Nebulove/main/Nebulove.woff2"
EMOJI_URL = "https://raw.githubusercontent.com/lingyicute/Yomi-Android/main/assets/Yomi-UI-Emoji.ttf"
HERE = Path(__file__).resolve().parent
DEFAULT_HTML = HERE.parent / "index.html"
BLOCK_RE = re.compile(r"<style>\s*(?:/\*\s*INLINE_FONTS\s*\*/\s*)?@font-face.*?</style>", re.S)
EXTRA = "：，。！？；“”‘’（）【】—…·《》×＝÷＋－、→←↑↓"


def download(url, path):
    with urllib.request.urlopen(url, timeout=120) as r, open(path, "wb") as out:
        out.write(r.read())


def subset(src, text):
    from fontTools.subset import Options, Subsetter
    from fontTools.ttLib import TTFont

    font = TTFont(src, recalcTimestamp=False)
    try:
        sub = Subsetter(options=Options())
        sub.populate(text=text)
        sub.subset(font)
        font.flavor = "woff2"
        buf = io.BytesIO()
        font.save(buf)
        return buf.getvalue(), set(font.getBestCmap())
    finally:
        font.close()


def is_emoji(ch):
    o = ord(ch)
    return o >= 0x1F000 or 0x2600 <= o <= 0x27BF or o in (0xFE0F, 0x200D)


def face(family, data):
    b64 = base64.b64encode(data).decode("ascii")
    return (
        "@font-face {\n"
        f"    font-family: '{family}';\n"
        f"    src: url('data:font/woff2;charset=utf-8;base64,{b64}') format('woff2');\n"
        "    font-weight: normal;\n"
        "    font-style: normal;\n"
        "    font-display: swap;\n"
        "}"
    )


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--html", type=Path, default=DEFAULT_HTML)
    ap.add_argument("--nebulove", type=Path, help="本地完整 Nebulove 字体（TTF/WOFF2），省略则下载")
    ap.add_argument("--emoji", type=Path, help="本地完整 Yomi-UI-Emoji.ttf，省略则下载")
    ap.add_argument("--check", action="store_true", help="只报告；不写页面")
    args = ap.parse_args()

    html = args.html.read_text(encoding="utf-8")
    if not BLOCK_RE.search(html):
        sys.exit(f"未找到内嵌字体 <style> 块：{args.html}")

    # 先去掉旧的字体块再收集字符，避免 base64 字符混进来
    body = BLOCK_RE.sub("", html)
    chars = {c for c in body if c not in "\n\r\t"} | {chr(c) for c in range(32, 127)} | set(EXTRA)
    text = "".join(sorted(c for c in chars if not is_emoji(c)))
    emoji = "".join(sorted(c for c in chars if is_emoji(c)))
    print(f"Nebulove 字符：{len(text)} 个；Emoji 码位：{len(emoji)} 个 {emoji}")

    with tempfile.TemporaryDirectory(prefix="yipour-font-") as tmp:
        neb_src = args.nebulove or Path(tmp) / "Nebulove.woff2"
        emo_src = args.emoji or Path(tmp) / "Yomi-UI-Emoji.ttf"
        if not args.nebulove:
            print("下载 Nebulove …"); download(NEBULOVE_URL, neb_src)
        if not args.emoji:
            print("下载 Yomi UI Emoji …"); download(EMOJI_URL, emo_src)
        neb, neb_cov = subset(neb_src, text)
        emo, emo_cov = subset(emo_src, emoji)

    print(f"Nebulove 子集：{len(neb) / 1024:.1f} KB；Emoji 子集：{len(emo) / 1024:.1f} KB")
    miss = [c for c in text if ord(c) not in neb_cov]
    if miss:
        print("⚠️ Nebulove 缺字（回退到系统字体）：" + "".join(miss))
    miss = [c for c in emoji if ord(c) not in emo_cov and ord(c) not in (0xFE0F, 0x200D)]
    if miss:
        print("⚠️ Emoji 缺字：" + "".join(miss))
    if args.check:
        print("--check：未写入页面。")
        return

    block = "<style>\n/* INLINE_FONTS */\n" + face("Nebulove", neb) + "\n" + face("Yomi-UI-Emoji", emo) + "\n</style>"
    updated, n = BLOCK_RE.subn(lambda _m: block, html, count=1)
    if n != 1:
        sys.exit("替换失败")
    args.html.write_text(updated, encoding="utf-8")
    print(f"已更新 {args.html}：{len(html.encode()) / 1024:.1f} KB → {len(updated.encode()) / 1024:.1f} KB")


if __name__ == "__main__":
    main()
