"""Embed https://github.com/lingyicute/Nebulove in the run-3 UI fonts.

The game loads baked Slug v7 data, not the source paths in FontDefs.lua.
Keep glyph IDs and fallback shapes. Use native spacing for ASCII letters
and digits with nonempty Nebulove outlines. See assets/nebulove/LICENSE.
"""
import hashlib
from io import BytesIO
from pathlib import Path
import struct

from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont

FONT = Path(__file__).resolve().parents[2] / 'assets/nebulove/Nebulove.ttf'
DIGEST = 'c40a831c4577807aaf7e264fad8dadb6dd2b8fe329bd39abdf74e3ef72770ae4'
FACES = ('Latin', 'Latin-Bold', 'Chinese-Uni-1', 'Chinese-Uni-2',
         'Chinese-Uni-3', 'Chinese-Uni-4', 'Chinese-Remaining')
WIDTH = 4096


class Outline(BasePen):
    def __init__(self, glyphs, scale, shift):
        super().__init__(glyphs)
        self.scale, self.shift = scale, shift
        self.edges = []

    def point(self, p):
        return (p[0] * self.scale + self.shift, p[1] * self.scale)

    def _moveTo(self, p):
        self.first = self.last = self.point(p)

    def _qCurveToOne(self, control, end):
        self.add(self.point(control), self.point(end))

    def _lineTo(self, end):
        self.add(self.point(end), self.point(end))

    def _closePath(self):
        self.add(self.first, self.first)

    def add(self, control, end):
        if not self.last == control == end:
            self.edges.append((self.last, control, end))
        self.last = end


def align(buf, stride, count):
    # Never split a curve pair or a glyph's band headers across texture rows.
    pos = len(buf) // stride
    left = WIDTH - pos % WIDTH
    if left < count:
        buf.extend(bytes(left * stride))
        pos += left
    return pos


def geometry(edges, curves, bands):
    # Each quadratic occupies two adjacent RGBA16F texels: P0,P1 and P2,_ .
    bounds = []
    for start, control, end in edges:
        pos = align(curves, 8, 2)
        curves.extend(struct.pack('<8e', *start, *control, *end, 0, 0))
        x, y = zip(start, control, end)
        bounds.append((min(x), min(y), max(x), max(y), pos))
    box = (min(e[0] for e in bounds), min(e[1] for e in bounds),
           max(e[2] for e in bounds), max(e[3] for e in bounds))
    n = min(12, 1 + len(edges) // 12)
    base = align(bands, 4, 2*n)
    bands.extend(bytes(8*n))
    header = base * 4
    # Horizontal rays first, then vertical. The shader can stop early once
    # remaining curves are behind the ray origin, so order by farthest extent.
    for axis in (1, 0):
        step = (box[axis+2] - box[axis]) / n
        ordered = sorted(bounds, key=lambda e: -e[3-axis])
        for i in range(n):
            lo = box[axis] + step*i - .001  # cover binary16 rounding
            hi = lo + step + .002
            ids = [e[4] for e in ordered if e[axis] != e[axis+2]
                   and e[axis] <= hi and e[axis+2] >= lo]
            struct.pack_into('<HH', bands, header, len(ids), len(bands)//4 - base)
            header += 4
            for pos in ids:
                bands.extend(struct.pack('<HH', pos % WIDTH, pos // WIDTH))
    l, b, r, t = box
    return struct.pack('<4f4H2fII8e', *box, base % WIDTH, base // WIDTH, n, n,
                       n/(r-l), n/(t-b), 0x01040000, 0, r, t, l, t, l, b, r, b)


def bake(data, font):
    def u32(off):
        return struct.unpack_from('<I', data, off)[0]

    if data[:12] != b'guls\0\x07\0\0fnt\0' or (u32(0x20), u32(0x38)) != (0x484c4634, 0x31365532):
        raise ValueError('unexpected run-3 Slug font')
    c, b = u32(0x34), u32(0x4c)
    if (u32(0x24) != WIDTH or u32(0x3c) != WIDTH or b-c != WIDTH*8*u32(0x28)
            or len(data)-b != WIDTH*4*u32(0x40)):
        raise ValueError('unexpected Slug texture layout')
    meta, curves, bands = bytearray(data[:c]), bytearray(data[c:b]), bytearray(data[b:])
    pages, entries, records = (0x50 + u32(i) for i in (0x5c, 0x60, 0x68))
    # Latin and Latin-Bold have a second, expanded outline per glyph.
    outlines = 0x50 + u32(0x6c) if u32(0x6c) else None
    if outlines is not None and (outlines < records + 128*u32(0x64)
                                 or outlines + 128*u32(0x64) > c):
        raise ValueError('invalid Slug outline table')
    glyphs = font.getGlyphSet()
    em = font['head'].unitsPerEm
    changed = set()
    for code, name in sorted(font.getBestCmap().items()):
        # 0x58 is a count. Alignment bytes past the last page read as
        # page zero, aliasing e.g. U+FF20 to the ASCII space in Latin.
        if code < 32 or code >> 8 >= u32(0x58):
            continue
        page, = struct.unpack_from('<H', meta, pages + 2*(code >> 8))
        if page == 0xffff:
            continue
        entry = entries + 4*(page*256 + code % 256)
        if entry+4 > records:
            raise ValueError('invalid Slug page')
        gid = u32(entry)
        if not gid or gid in changed:
            continue
        rec = records + 128*gid
        if gid >= u32(0x64) or rec+128 > c:
            raise ValueError(f'invalid Slug index for U+{code:04X}')
        advance, = struct.unpack_from('<f', meta, rec+72)
        glyph = glyphs[name]
        if not u32(rec+20) or advance <= 0 or glyph.width <= 0:
            continue
        proportional = code < 128 and chr(code).isalnum()
        if proportional:
            # Do not center a narrow glyph inside the old Lato advance, or
            # shrink taller glyphs to fit the width of e.g. Lato's lowercase f.
            pen = Outline(glyphs, 1/em, 0)
        else:
            scale = min(1/em, advance/glyph.width)
            pen = Outline(glyphs, scale, (advance - glyph.width*scale)/2)
        glyph.draw(pen)
        if not pen.edges:
            continue
        record = geometry(pen.edges, curves, bands)
        targets = [rec]
        if proportional and outlines is not None:
            # Reuse the fill silhouette rather than leaving a wider Lato
            # silhouette underneath the newly spaced glyph.
            targets.append(outlines + 128*gid)
        for target in targets:
            meta[target:target+len(record)] = record
            if proportional:
                struct.pack_into('<f', meta, target+0x48, glyph.width/em)
                # Drop the outgoing Lato pair range, not its shared data.
                struct.pack_into('<I', meta, target+0x64, 0)
        changed.add(gid)
    if not changed:
        raise ValueError('no matching UI glyphs')
    for buf, stride, off in ((curves, 8, 0x28), (bands, 4, 0x40)):
        align(buf, stride, WIDTH)
        struct.pack_into('<I', meta, off, len(buf)//(stride*WIDTH))
    struct.pack_into('<I', meta, 0x4c, c+len(curves))
    return b''.join((meta, curves, bands)), len(changed)


def replacements(archive):
    raw = FONT.read_bytes()
    if hashlib.sha256(raw).hexdigest() != DIGEST:
        raise ValueError('unexpected Nebulove.ttf')
    output = {f'res/font/lato_{style}.ttf': raw for style in
              ('regular', 'light', 'italic', 'light_italic')}
    with TTFont(BytesIO(raw)) as font:
        for face in FACES:
            path = f'assets/Data/Fonts/Bin/{face}.slug'
            output[path], _ = bake(archive.read(path), font)
    return output
