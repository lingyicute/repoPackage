#!/usr/bin/env python3
"""Verify fast_login.py instruction encoding and tamper checks against 433304 libBootloader.so."""
import struct
import sys
import unittest
from pathlib import Path

from capstone import Cs, CS_ARCH_ARM64, CS_MODE_ARM

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fast_login


class FastLoginTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if len(sys.argv) > 1 and Path(sys.argv[1]).exists():
            cls.raw = Path(sys.argv[1]).read_bytes()
        else:
            sample = Path("/tmp/sample/lib/arm64-v8a/libBootloader.so")
            if not sample.exists():
                raise unittest.SkipTest("libBootloader.so sample not provided")
            cls.raw = sample.read_bytes()

    def test_patch_and_disasm(self):
        patched, rep = fast_login.patch(self.raw)
        self.assertEqual(len(patched), len(self.raw))
        self.assertEqual(rep["newtosky_sync_hook"], "0xe36a08")
        md = Cs(CS_ARCH_ARM64, CS_MODE_ARM)

        def dis(va, count):
            off = va - 0x4000
            return [(i.address, f"{i.mnemonic} {i.op_str}".strip())
                    for i in md.disasm(patched[off:off + count * 4], va, count)]

        # Verify hooks in AccountServerClient::Update & NewToSky::Update
        self.assertEqual(dis(0xE36A08, 1)[0][1], "b #0x2bfce60")
        self.assertEqual(dis(0xF29EF4, 1)[0][1], "b #0xf29da4")
        self.assertEqual(dis(0xF29F6C, 1)[0][1], "b #0xf29da4")
        self.assertEqual(dis(0xF29F8C, 1)[0][1], "b #0xf29da4")
        self.assertEqual(dis(0xF2A1DC, 1)[0][1], "b #0x2bfce40")

        # Verify AccountServerClient trampoline
        acct_insns = [op for _, op in dis(0x2BFCE40, 7)]
        self.assertEqual(acct_insns, [
            "mov x0, sp",
            "bl #0xe26290",
            "ldrb w8, [x20, #0xc]",
            "cmp w8, #2",
            "b.eq #0x2bfce58",
            "b #0xf29da4",
            "b #0xf2a1e4",
        ])

        # Verify NewToSky sync cave prologue/epilogue & key calls
        sync_insns = dis(0x2BFCE60, 64)
        ops = [op for _, op in sync_insns]
        self.assertEqual(ops[0], "stp x21, x22, [sp, #-0x20]!")
        self.assertEqual(ops[1], "stp x23, x24, [sp, #0x10]")
        self.assertIn("bl #0xf14178", ops)
        self.assertIn("bl #0xf14c8c", ops)
        self.assertIn("b #0xe387b4", ops)
        self.assertIn("b #0xe387ec", ops)

    def test_tamper_rejected(self):
        for va in (0xE36A08, 0xE387B4, 0xF29EF4, 0xF2A1DC, 0x2BFCE60):
            bad = bytearray(self.raw)
            bad[va - 0x4000] ^= 1
            with self.assertRaises(fast_login.FastLoginError):
                fast_login.verify(bytes(bad))


if __name__ == "__main__":
    unittest.main(argv=[sys.argv[0]])
