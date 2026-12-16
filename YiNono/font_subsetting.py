#!/usr/bin/env python3
"""
Font subsetting for YiNono — keeps index.html a single, offline, zero-request file.

    pip install fonttools brotli
    python3 font_subsetting.py [path/to/index.html] \
        --nebulove /path/to/Nebulove.woff2 \
        --emoji    /path/to/Yomi-UI-Emoji.ttf

Sources (both accept .ttf / .otf / .woff2):
  * Nebulove       https://github.com/lingyicute/Nebulove  (Nebulove.woff2)
  * Yomi-UI-Emoji  https://github.com/lingyicute/Yomi-Android  (assets/Yomi-UI-Emoji.ttf)

The script walks the page, collects exactly the characters it can render (plus
printable ASCII and CJK punctuation), subsets both typefaces to those glyphs and
writes the base64 WOFF2 back into the INLINE_FONTS <style> block of the page.
"""
import argparse
import base64
import re
import tempfile
from html import unescape
from html.parser import HTMLParser
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

BLOCK_RE = re.compile(r'<style>\s*(?:/\*\s*INLINE_FONTS\s*\*/\s*)?@font-face.*?</style>', re.S)
CJK_PUNCT = ['：', '，', '。', '！', '？', '；', '“', '”', '‘', '’',
             '（', '）', '【', '】', '—', '…', '·', '《', '》', '×', '＝', '÷', '＋', '－', '、']


# 这些词之后出现的 “/” 是正则字面量的开头，而不是除号。
_REGEX_AFTER_WORDS = {"return", "typeof", "instanceof", "in", "of", "new", "delete", "void",
                      "throw", "case", "do", "else", "yield", "await"}
_REGEX_AFTER_CHARS = set("(,=:[!&|?{};+-*%<>~^")


def _is_ident(ch):
    return ch.isalnum() or ch in "_$"


def _scan_js(src, i, in_template_expr=False):
    """扫描 JS 源码，去掉注释，保留字符串、模板字符串与正则字面量原样。

    返回 (文本, 结束位置)。这不是完整的 JS 解析器：除号与正则的区分只看前一个
    有效记号（足够覆盖常见写法）。
    """
    out, n, depth, last, word = [], len(src), 0, "", ""
    while i < n:
        c = src[i]
        nxt = src[i + 1] if i + 1 < n else ""
        if c in "'\"":
            j = i + 1
            while j < n and src[j] != c and src[j] not in "\r\n":
                j += 2 if src[j] == "\\" else 1
            out.append(src[i:j + 1]); i = j + 1; last, word = c, ""
        elif c == "`":
            out.append(c); i += 1
            while i < n and src[i] != "`":
                if src[i] == "\\":
                    out.append(src[i:i + 2]); i += 2
                elif src.startswith("${", i):
                    out.append("${")
                    text, i = _scan_js(src, i + 2, True)
                    out.append(text)
                else:
                    out.append(src[i]); i += 1
            out.append("`"); i += 1; last, word = "`", ""
        elif c == "/" and nxt == "/":
            j = i
            while j < n and src[j] not in "\r\n":
                j += 1
            out.append(" "); i = j
        elif c == "/" and nxt == "*":
            j = src.find("*/", i + 2)
            out.append(" "); i = n if j < 0 else j + 2
        elif c == "/" and (not last or last in _REGEX_AFTER_CHARS or word in _REGEX_AFTER_WORDS):
            j, in_class = i + 1, False
            while j < n and src[j] not in "\r\n" and (in_class or src[j] != "/"):
                if src[j] == "\\":
                    j += 1
                elif src[j] == "[":
                    in_class = True
                elif src[j] == "]":
                    in_class = False
                j += 1
            if j < n and src[j] == "/":
                out.append(src[i:j + 1]); i = j + 1; last, word = "/", ""
            else:                                  # 没有闭合：当作除号
                out.append(c); i += 1; last, word = c, ""
        else:
            if in_template_expr:
                if c == "{":
                    depth += 1
                elif c == "}":
                    if depth == 0:
                        out.append(c)
                        return "".join(out), i + 1
                    depth -= 1
            glued = i > 0 and _is_ident(src[i - 1])
            out.append(c); i += 1
            if _is_ident(c):
                word = word + c if glued and word else c
                last = c
            elif not c.isspace():
                last, word = c, ""
            elif word:
                last = word[-1]
    return "".join(out), i


def strip_js_comments(src):
    return _scan_js(src, 0)[0]


class TextParser(HTMLParser):
    """按 HTML 语法收集会进入页面的文字：忽略 HTML 注释、<style>，<script> 去掉 JS 注释。"""
    CDATA_CONTENT_ELEMENTS = (
        "script", "style", "textarea", "title", "xmp", "iframe", "noembed", "noframes", "noscript"
    )

    def __init__(self, html):
        super().__init__(convert_charrefs=False)
        self.tag, self.strip_js, self.text, self.attrs = None, False, [], []
        self.feed(html)
        self.close()

    def handle_starttag(self, tag, attrs):
        if self.tag != "style":
            self.attrs.extend(v for _, v in attrs if v is not None)
        self.tag = tag
        kind = (dict(attrs).get("type") or "").strip().lower()
        self.strip_js = tag == "script" and (not kind or "javascript" in kind or kind == "module")

    def handle_endtag(self, tag):
        self.tag = None

    def handle_data(self, data):
        if self.tag == "style":
            return
        self.text.append(strip_js_comments(data) if self.tag == "script" and self.strip_js else data)

    def handle_entityref(self, name):
        self.handle_data("&" + name + ";")

    def handle_charref(self, name):
        self.handle_data("&#" + name + ";")


def strip_non_render_text(html):
    """剔除不会渲染的文字：HTML 注释、<style>、<script> 里的注释。"""
    parser = TextParser(html)
    return " ".join(parser.text + parser.attrs)




def parse_args():
    parser = argparse.ArgumentParser(description='Subset and inline the fonts used by YiNono.')
    parser.add_argument('index', nargs='?', type=Path,
                        default=Path(__file__).with_name('index.html'),
                        help='HTML file to update (default: index.html next to this script)')
    parser.add_argument('--nebulove', required=True, type=Path, help='path to Nebulove (.ttf / .woff2)')
    parser.add_argument('--emoji', required=True, type=Path, help='path to Yomi-UI-Emoji (.ttf)')
    return parser.parse_args()


def subset(src, text, out):
    font = TTFont(src)
    try:
        subsetter = Subsetter(options=Options())
        subsetter.populate(text=text)
        subsetter.subset(font)
        font.flavor = 'woff2'
        font.save(out)
        size = out.stat().st_size
        print(f'{out.name}: {size} bytes ({size / 1024:.1f} KB), glyphs={font["maxp"].numGlyphs}')
    finally:
        font.close()
    return out


def b64(path):
    return base64.b64encode(path.read_bytes()).decode('ascii')


def main():
    args = parse_args()
    html = args.index.read_text(encoding='utf-8')
    if not BLOCK_RE.search(html):
        raise SystemExit(f'Error: inline-fonts <style> block not found in {args.index}')

    # ---- 1. Characters the page can render (the old font blocks are excluded) ----
    # 只收会渲染的文字：HTML 注释、<style>（含旧字体块）、<script> 里的 JS 注释都不算；
    # <noscript> 提示、属性值、JS 字符串（可能是界面文案）照常保留。
    page = strip_non_render_text(html)
    chars = set(page) | set(unescape(page))
    chars.update(chr(c) for c in range(32, 127))   # printable ASCII
    chars.update(CJK_PUNCT)
    chars -= set('\n\r\t')
    text = ''.join(sorted(chars))
    print(f'Nebulove charset: {len(chars)} unique chars')

    # ---- 2. Emoji codepoints present in the page ----
    emoji = {c for c in page
             if ord(c) >= 0x1F000                  # emoji blocks (🎉 …)
             or 0x2600 <= ord(c) <= 0x27BF         # misc symbols & dingbats (❤ …)
             or ord(c) in (0xFE0F, 0x200D)}        # VS16 / ZWJ
    emoji_text = ''.join(sorted(emoji))
    print(f'Yomi-UI-Emoji charset: {len(emoji)} codepoints -> {emoji_text}')

    with tempfile.TemporaryDirectory(prefix='yinono-fonts-') as tmp:
        tmp = Path(tmp)
        neb = subset(args.nebulove, text, tmp / 'Nebulove-subset.woff2')
        emo = subset(args.emoji, emoji_text, tmp / 'Yomi-UI-Emoji-subset.woff2')

        font_css = f'''@font-face {{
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

    # ---- 3. Replace the inline-fonts block in place (the sentinel keeps it findable) ----
    new_block = '<style>\n/* INLINE_FONTS */\n' + font_css + '\n</style>'
    html, n = BLOCK_RE.subn(lambda m: new_block, html, count=1)
    if n != 1:
        raise SystemExit(f'Error: inline-fonts <style> block not found in {args.index}')

    args.index.write_text(html, encoding='utf-8')
    size = args.index.stat().st_size
    print(f'{args.index} updated: {size} bytes ({size / 1024:.1f} KB)')


if __name__ == '__main__':
    main()
