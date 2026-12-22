#!/usr/bin/env python3
"""Run against a clean 433304 libBootloader.so (no APK or extra modules needed)."""
import struct
import sys
from pathlib import Path

import patch_bootloader as patch


def check(original):
    def word(data, pc):
        return struct.unpack_from('<I', data, pc - 0x4000)[0]

    custom, _ = patch.patch_shop_url(original, 'https://sky.test')
    for free in (False, True):
        source = patch.patch_free_flight(custom)[0] if free else custom
        data, _ = patch.build_patched_library(source, 'https://sky.test')
        assert len(data) == len(original)
        for pc, dest in [(0x1fe56b4, 0x1fe5908), (0x1fe5b78, 0x1fe5dbc),
                         (0x15a2bd8, 0x15a2da8), (0x15a2e18, 0x15a2e80),
                         (0x15e8468, 0x15e852c), (0x15e85bc, 0x15e8688)]:
            assert word(data, pc) == 0x14000000 | ((dest - pc) // 4)
        for pc, dest in [(0x15e8584, 0x126e29c), (0x15e85ac, 0x12c5bec), (0x15e85b8, 0x12c6770)]:
            assert word(data, pc) == 0x94000000 | (((dest - pc) // 4) & 0x3ffffff)
        assert word(data, 0x233a7e8) == 0x52a00009 | (0x421c << 5)
        for pc, dest in [(0x233a7ec, 0x2bfce00), (0x2bfce10, 0x233a7f0),
                         (0x233a988, 0x2bfce20), (0x2bfce30, 0x233a98c)]:
            assert word(data, pc) == 0x14000000 | (((dest - pc) // 4) & 0x3ffffff)
        assert word(data, 0x233eea0) == (0xd503201f if free else word(original, 0x233eea0))
        for pc in (0xf29cd8, 0xf2a794):
            assert word(data, pc) == 0xd503201f
    for pc in (0xf29cd8, 0xf2a794, 0x1fe5908, 0x1fe5dbc, 0x15a2d20, 0x15a2e54, 0x15e8608, 0x233a818, 0x233a988, 0x2bfce00):
        bad = bytearray(original)
        bad[pc - 0x4000] ^= 1
        try:
            patch.verify_library(bad)
        except patch.PatchError:
            continue
        raise AssertionError(f'unexpected code at {pc:#x} was accepted')


if __name__ == '__main__':
    check(Path(sys.argv[1]).read_bytes())
    print('433304 native gameplay checks passed')
