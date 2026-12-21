"""Run with fonttools, unicorn and the bundled font; no APK required."""
import struct
import unittest
from unicorn import Uc, UC_ARCH_ARM64, UC_MODE_ARM
from unicorn.arm64_const import (UC_ARM64_REG_S0, UC_ARM64_REG_S3,
    UC_ARM64_REG_S4, UC_ARM64_REG_S9)

import nebulove
from patch_bootloader import BOOST_WORDS


class ClientUI(unittest.TestCase):
    def test_boost(self):
        cpu = Uc(UC_ARCH_ARM64, UC_MODE_ARM)
        for addr in (0x233a000, 0x2bfc000):
            cpu.mem_map(addr, 4096)
        for pc, code in BOOST_WORDS.items():
            cpu.mem_write(pc, struct.pack(f'<{len(code)}I', *code))
        for glide, lift, thrust in [(0, 39, 20), (.1, 3, 30), (1, 3, 30)]:
            for src, out, pc, end, expected in [
                    (UC_ARM64_REG_S9, UC_ARM64_REG_S3, 0x233a7e8, 0x233a7f0, lift),
                    (UC_ARM64_REG_S0, UC_ARM64_REG_S4, 0x233a988, 0x233a98c, thrust)]:
                cpu.reg_write(src, struct.unpack('<I', struct.pack('<f', glide))[0])
                cpu.emu_start(pc, end, count=10)
                self.assertEqual(cpu.reg_read(out), struct.unpack('<I', struct.pack('<f', expected))[0])

    def test_slug(self):
        # Minimal run-3 font: two mapped glyphs and one unmapped record.
        data = bytearray(4096 + 4096*12)
        data[:12] = b'guls\0\x07\0\0fnt\0'
        struct.pack_into('<III8xIIII8xI', data, 0x20, 0x484c4634, 4096, 1,
                         4096, 0x31365532, 4096, 1, 4096+4096*8)
        struct.pack_into('<5I', data, 0x58, 0x4f, 0x170, 0x270, 4, 0xb70)
        data[0x1c0:0x2c0] = b'\xff'*256
        for page, (char, gid) in enumerate([('A', 1), ('中', 2)]):
            struct.pack_into('<H', data, 0x1c0 + 2*(ord(char)>>8), page)
            struct.pack_into('<I', data, 0x2c0 + page*1024 + ord(char)%256*4, gid)
            struct.pack_into('<HH', data, 0xbc0+gid*128+20, 1, 1)
            struct.pack_into('<f', data, 0xbc0+gid*128+72, 1)
        # The padding following the final valid page must not alias page 0.
        struct.pack_into('<H', data, 0x1c0+2*0x4f, 0)
        struct.pack_into('<I', data, 0x2c0+4*0x11, 3)  # U+4F11 休
        struct.pack_into('<HH', data, 0xd40+20, 1, 1)
        struct.pack_into('<f', data, 0xd40+72, 1)
        with nebulove.TTFont(nebulove.FONT) as font:
            out, n = nebulove.bake(data, font)
        self.assertEqual(n, 2)
        self.assertEqual(out[0xd40:4096], data[0xd40:4096])
        band, = struct.unpack_from('<I', out, 0x4c)
        self.assertEqual(out[band:band+16384], data[-16384:])
        for rec in (0xc40, 0xcc0):
            x, y, nx, ny = struct.unpack_from('<4H', out, rec+16)
            base = band + 4*(y*4096+x)
            self.assertGreaterEqual(base, band+16384)
            for i in range(nx+ny):
                count, offset = struct.unpack_from('<HH', out, base+4*i)
                self.assertGreaterEqual(offset, nx+ny)
                for j in range(count):
                    cx, cy = struct.unpack_from('<HH', out, base+4*(offset+j))
                    self.assertLess(cx, 4095)
                    self.assertLessEqual(4096+8*(cy*4096+cx+2), band)
        with self.assertRaises(ValueError):
            nebulove.bake(data[:-1], None)
