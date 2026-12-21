"""Offline asset regressions: python -m unittest test_render_assets (Pillow, fonttools)."""
from pathlib import Path
import struct
import tempfile
import unittest

from PIL import Image

import nebulove
from make_texture_ktx import prepare_image


class RenderAssets(unittest.TestCase):
    def test_logo_alpha(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'edge.png'
            src = Image.new('RGBA', (3, 1))
            src.putdata([(255, 255, 255, a) for a in (0, 1, 128)])
            src.save(path)
            self.assertEqual(prepare_image(path, 3, 1).tobytes(), src.tobytes())
            logo = prepare_image(path, 3, 1, premultiply=True)
            self.assertEqual(logo.getpixel((1, 0)), (1, 1, 1, 1))
            self.assertEqual(logo.getpixel((2, 0)), (128, 128, 128, 128))
            logo = prepare_image(path, 12, 12, premultiply=True)
            self.assertEqual(logo.getpixel((11, 3)), (0, 0, 0, 0))
            self.assertEqual(logo.getpixel((11, 4)), (128, 128, 128, 128))
            self.assertEqual(logo.getpixel((11, 8)), (0, 0, 0, 0))
            self.assertEqual(logo.getchannel('R').tobytes(), logo.getchannel('A').tobytes())

    def test_spacing(self):
        chars = '01Wif. '
        data = bytearray(4096 + 4096*12)
        data[:12] = b'guls\0\x07\0\0fnt\0'
        struct.pack_into('<III8xIIII8xI', data, 0x20, 0x484c4634, 4096, 1,
                         4096, 0x31365532, 4096, 1, 4096+4096*8)
        struct.pack_into('<6I', data, 0x58, 1, 0x170, 0x1b0, 8, 0x5b0, 0x9b0)
        for gid, ch in enumerate(chars, 1):
            struct.pack_into('<I', data, 0x200+4*ord(ch), gid)
            for base in (0x600, 0xa00):
                rec = base + 128*gid
                struct.pack_into('<HH', data, rec+20, 1, 1)
                struct.pack_into('<f', data, rec+72, .25 if ch == 'f' else .58)
                struct.pack_into('<I', data, rec+100, 0x100001)
        with nebulove.TTFont(nebulove.FONT) as font:
            out, count = nebulove.bake(data, font)
            cmap = font.getBestCmap()
            self.assertEqual(count, 6)
            for gid, ch in enumerate(chars, 1):
                rec = 0x600 + 128*gid
                if ch.isalnum():
                    name = cmap[ord(ch)]
                    em = font['head'].unitsPerEm
                    for pos in (rec, rec+1024):
                        self.assertAlmostEqual(struct.unpack_from('<f', out, pos+72)[0],
                                               font['hmtx'][name][0]/em)
                        self.assertAlmostEqual(struct.unpack_from('<f', out, pos)[0],
                                               font['glyf'][name].xMin/em)
                        self.assertEqual(struct.unpack_from('<I', out, pos+100)[0], 0)
                else:
                    self.assertEqual(out[rec+72:rec+128], data[rec+72:rec+128])
                    self.assertEqual(out[rec+1024:rec+1152], data[rec+1024:rec+1152])
                    if ch == ' ':
                        self.assertEqual(out[rec:rec+128], data[rec:rec+128])
        struct.pack_into('<I', data, 0x6c, 0xfa0)
        with self.assertRaisesRegex(ValueError, 'outline table'):
            nebulove.bake(data, None)
