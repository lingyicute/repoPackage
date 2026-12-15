#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Nebulove 字体子集化 & 内嵌（页面保持离线、无运行时网络请求）。

  pip install -r requirements-dev.txt
  python3 scripts/subset_font.py                      # 子集化并原子更新 index.html
  python3 scripts/subset_font.py --check              # 只报告，不写文件；内嵌字体过期时退出码为 1（可用于 CI）
  python3 scripts/subset_font.py --force              # 即使字符集没变也重新生成（例如调整了子集化参数）
  python3 scripts/subset_font.py --ttf Nebulove.woff2 # 使用本地完整字体，不下载

做法：收集页面里所有可能渲染出来的字符（正文、属性、JS 字符串；会去掉 CSS/JS 注释），
再加上可打印 ASCII 与常用中文标点，只保留这些字形，转成 woff2 后 base64 内嵌。
缺字或字体不可用时页面会回退到系统字体，不会请求任何远程资源。
"""
import argparse
import base64
import io
import os
import re
import sys
import tempfile
import urllib.request
from pathlib import Path

FONT_URL = "https://raw.githubusercontent.com/lingyicute/Nebulove/main/Nebulove.woff2"
HERE = Path(__file__).resolve().parent
DEFAULT_HTML = HERE.parent / "index.html"

ASCII = {chr(c) for c in range(32, 127)}
PUNCT = set("：，。！？；‘’“”（）【】—…·《》×＝÷＋－、「」∞→←↑↓✓±≤≥")

BLOCK_RE = re.compile(
    r"/\* ===== Nebulove 子集（内嵌，离线可用）=====.*?\*/\s*@font-face\s*\{[^}]*\}",
    re.S,
)
CSS_COMMENT_RE = re.compile(r"/\*.*?\*/", re.S)
HTML_COMMENT_RE = re.compile(r"<!--.*?-->", re.S)
JS_LINE_COMMENT_RE = re.compile(r"^\s*//.*$", re.M)
# 行尾注释：`//` 前必须是空白（排除 https://），且注释内不含引号 / 反引号（排除字符串里的 " // "）。
JS_TRAIL_COMMENT_RE = re.compile(r"(?<=\s)//[^\n'\"`]*$", re.M)
FONT_DATA_RE = re.compile(r"data:font/woff2;[^,]*;base64,([A-Za-z0-9+/=]+)")


def collect_chars(html: str) -> set:
    """收集需要内嵌的字符（保守：宁多勿少）。"""
    body = BLOCK_RE.sub("", html)
    body = HTML_COMMENT_RE.sub("", body)
    body = CSS_COMMENT_RE.sub("", body)
    body = JS_LINE_COMMENT_RE.sub("", body)
    body = JS_TRAIL_COMMENT_RE.sub("", body)
    chars = {ch for ch in body if ord(ch) > 126 and ch not in "\r\n\t"}
    return chars | ASCII | PUNCT


def embedded_codepoints(html: str):
    """读出页面里当前内嵌字体实际包含的码点；读不出来（没有内嵌 / 缺 fontTools 依赖）返回 None。"""
    m = BLOCK_RE.search(html)
    d = FONT_DATA_RE.search(m.group(0)) if m else None
    if not d:
        return None
    from fontTools.ttLib import TTFont

    font = TTFont(io.BytesIO(base64.b64decode(d.group(1))))
    return {chr(c) for c in font.getBestCmap()}


def load_font(path):
    from fontTools.ttLib import TTFont

    if path:
        return TTFont(path), Path(path).stat().st_size
    print(f"下载字体：{FONT_URL}")
    with urllib.request.urlopen(FONT_URL, timeout=60) as resp:
        data = resp.read()
    return TTFont(io.BytesIO(data)), len(data)


def subset(font, chars: set) -> bytes:
    from fontTools import subset as ftsubset

    options = ftsubset.Options()
    options.flavor = "woff2"
    options.layout_features = ["*"]
    options.name_IDs = [1, 2, 3, 4, 6]
    options.notdef_outline = True
    options.glyph_names = False
    # 页面只在现代浏览器的屏幕渲染里使用：去掉 TrueType 指令（hinting）可以减小体积，
    # DSIG / gasp 这类只对旧式光栅化有意义的表也不需要。
    options.hinting = False
    options.drop_tables = list(options.drop_tables) + [t for t in ("DSIG", "gasp") if t not in options.drop_tables]
    sub = ftsubset.Subsetter(options)
    sub.populate(unicodes=[ord(c) for c in sorted(chars)])
    sub.subset(font)
    buf = io.BytesIO()
    font.flavor = "woff2"
    font.save(buf)
    return buf.getvalue()


def build_block(woff2: bytes, covered: int, original_kb: float) -> str:
    b64 = base64.b64encode(woff2).decode("ascii")
    return (
        "/* ===== Nebulove 子集（内嵌，离线可用）=====\n"
        f"   由 scripts/subset_font.py 生成：覆盖 {covered} 个 Unicode 码点。\n"
        f"   {original_kb:.1f} KB → {len(woff2) / 1024:.1f} KB woff2（base64 后 {len(b64) / 1024:.1f} KB）。\n"
        "   仅使用内嵌字体；不可用或缺字时回退到系统字体，不请求远程资源。 ===== */\n"
        "@font-face {\n"
        "  font-family: 'Nebulove';\n"
        f"  src: url(\"data:font/woff2;charset=utf-8;base64,{b64}\") format('woff2');\n"
        "  font-weight: normal;\n"
        "  font-style: normal;\n"
        "  font-display: swap;\n"
        "}"
    )


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--html", default=str(DEFAULT_HTML), help="目标页面（默认 ../index.html）")
    ap.add_argument("--ttf", help="本地完整字体（woff2/ttf），不下载")
    ap.add_argument("--check", action="store_true", help="只报告，不写入；内嵌字体过期则退出码为 1")
    ap.add_argument("--force", action="store_true", help="字符集未变化时也重新生成")
    args = ap.parse_args()

    html_path = Path(args.html)
    html = html_path.read_text(encoding="utf-8")
    if not BLOCK_RE.search(html):
        print("错误：页面里找不到 Nebulove 内嵌字体块（/* ===== Nebulove 子集 ... */ + @font-face）。", file=sys.stderr)
        return 2

    chars = collect_chars(html)
    font, size = load_font(args.ttf)
    cmap = font.getBestCmap()
    covered = {c for c in chars if ord(c) in cmap}
    missing = sorted(chars - covered - {" "})
    woff2 = subset(font, covered)
    block = build_block(woff2, len(covered), size / 1024)

    print(f"需要字符 {len(chars)} 个，字体覆盖 {len(covered)} 个，缺字 {len(missing)} 个（将回退系统字体）。")
    if missing:
        print("缺字示例：" + "".join(missing[:60]))
    print(f"子集 {len(woff2) / 1024:.1f} KB woff2（原始 {size / 1024:.1f} KB）。")
    have = embedded_codepoints(html)
    want = {c for c in covered}
    stale = have is None or not want <= have or bool(have - want - {chr(0)})
    if have is not None:
        lack = sorted(want - have)
        extra = sorted(have - want - {chr(0)})
        print(f"当前内嵌字体：{len(have)} 个码点；缺少 {len(lack)} 个、多余 {len(extra)} 个。")
        if lack:
            print("  缺少：" + "".join(lack[:60]))
        if extra:
            print("  多余：" + "".join(extra[:60]))
    if args.check:
        print("--check：未写入任何文件。" + ("内嵌字体已过期，请运行 scripts/subset_font.py。" if stale else "内嵌字体是最新的。"))
        return 1 if stale else 0
    if not stale and not args.force:
        print("字体已是最新，无需改动（需要强制重新生成请加 --force）。")
        return 0

    new_html = BLOCK_RE.sub(lambda _m: block, html, count=1)
    if new_html == html:
        print("字体已是最新，无需改动。")
        return 0
    fd, tmp = tempfile.mkstemp(dir=str(html_path.parent), suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8", newline="") as fh:
        fh.write(new_html)
    os.chmod(tmp, html_path.stat().st_mode & 0o777)
    os.replace(tmp, html_path)
    print(f"已更新 {html_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
