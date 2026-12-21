"""Run with keystone-engine==0.9.2 and unicorn. No APK required.

Exercise actual assembled instructions up to the game's API boundaries.
"""
import hashlib
import re
from unittest.mock import patch
import build_private_client as builder
import struct
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from unicorn import Uc, UC_ARCH_ARM64, UC_MODE_ARM, UC_HOOK_CODE
from unicorn.arm64_const import (UC_ARM64_REG_SP as SP, UC_ARM64_REG_X0 as X0, UC_ARM64_REG_X1 as X1,
    UC_ARM64_REG_X2 as X2, UC_ARM64_REG_X19 as X19, UC_ARM64_REG_X20 as X20,
    UC_ARM64_REG_X22 as X22, UC_ARM64_REG_LR as LR, UC_ARM64_REG_PC as PC)
import private_actions as actions
import teleport_picker as picker


class Chat(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        catalog = Path(__file__).resolve().parents[2] / 'docs/MAPS.md'
        cls.maps = re.findall(r'^\| [^|]+ \| `(\w+)` \|', catalog.read_text(), re.M)
        with TemporaryDirectory() as tmp:
            apk = Path(tmp) / 'sample.apk'
            with ZipFile(apk, 'w') as archive:
                for name in [*cls.maps, 'AssetOnly']:
                    archive.writestr(f'assets/Data/Levels/{name}/Objects.level.bin', b'')
            cls.destinations = actions.apk_levels(apk)
        asm = actions.Ks(actions.KS_ARCH_ARM64, actions.KS_MODE_LITTLE_ENDIAN)
        cls.dress = bytes(asm.asm(actions.DRESS, addr=actions.DRESS_PC)[0])
        cls.start = 0xe35cd4
        cls.code = actions.assemble_chat(asm, cls.start, cls.destinations)

    def test_catalog_bounds(self):
        self.assertEqual(self.destinations, set(self.maps))
        # A lookup reading even one word past the table would accept this ID.
        self.code += struct.pack('<I', actions.level_id('AssetOnly'))
        self.assertEqual(self.send('/tp AssetOnly 0'), ['discard'])

    def test_missing_map(self):
        with TemporaryDirectory() as tmp:
            apk = Path(tmp) / 'missing.apk'
            with ZipFile(apk, 'w') as archive:
                for name in self.maps[1:]:
                    archive.writestr(f'assets/Data/Levels/{name}/Objects.level.bin', b'')
            with self.assertRaisesRegex(ValueError, self.maps[0]):
                actions.apk_levels(apk)

    def send(self, text, busy=False):
        cpu = Uc(UC_ARCH_ARM64, UC_MODE_ARM)
        cpu.mem_map(0x10000, 0x20000)
        cpu.mem_map(0xe35000, 0x2000)
        cpu.mem_write(self.start, self.code)
        cpu.mem_map(actions.DRESS_PC & ~4095, 4096)
        cpu.mem_write(actions.DRESS_PC, self.dress)
        cpu.reg_write(SP, 0x30000)
        for addr, ptr in [(0x13740, 0x21000), (0x21048, 0x22000), (0x22010, 0x21000)]:
            cpu.mem_write(addr, struct.pack('<Q', ptr))
        cpu.mem_write(0x21270, struct.pack('<Q', 0x22000))
        cpu.mem_write(0x21269, b'\xff')
        if not busy:
            cpu.mem_write(0x21469, b'\xff')
        cpu.reg_write(X19, 0x10000)
        cpu.reg_write(X20, 0x11000)
        cpu.reg_write(X22, 0x12000)
        cpu.mem_write(0x120e8, text.encode() + b'\0')
        cpu.mem_write(0x10018, struct.pack('<Q', 0x13000))
        cpu.mem_write(0x13528, struct.pack('<Q', 0x14000))
        exits = {0x14cb494: 'sent', 0x14cb49c: 'discard', 0xf2f070: 'normal'}
        calls = {0x1bf88a0, 0x19f5514, 0x14aacf0, 0x1752e30, 0xe0e108, 0xe234d4, 0x1752e04}
        result = []
        def intercept(u, pc, size, extra):
            if pc in exits:
                result.append(exits[pc])
                u.emu_stop()
                return
            if pc == 0x1bf88a0:
                self.assertEqual(u.reg_read(X1), 0x22000)
                obj = u.reg_read(X0)
                self.assertEqual(bytes(u.mem_read(obj+0x50, 2)), b'\x00\x01')
                result.append(struct.unpack('<I', u.mem_read(obj+0x54, 4))[0])
            if pc == 0x19f5514:
                self.assertEqual(u.reg_read(SP), 0x30000)
                self.assertEqual(u.reg_read(X0), 0x22000)
                result.append('open')
            if pc == 0x1752e30:
                u.reg_write(X0, 0x23000)
            if pc in (0xe0e108, 0xe234d4):
                length = u.reg_read(X2) if pc == 0xe0e108 else 65
                result.append(bytes(u.mem_read(u.reg_read(X1), length)).split(b'\0')[0].decode())
            if pc == 0x1752e04:
                self.assertEqual(u.reg_read(X0), 0x23000)
                result.append('dispatch')
            u.reg_write(PC, u.reg_read(LR))
        for page in {pc & ~4095 for pc in calls | set(exits)}:
            cpu.mem_map(page, 4096)
        for pc in calls | set(exits):
            cpu.hook_add(UC_HOOK_CODE, intercept, begin=pc, end=pc)
        cpu.emu_start(self.start, 0, count=5000)
        return result

    def test_assembly(self):
        # Synthetic ELF with small file ranges mapped to run-3 virtual addresses.
        lib = bytearray(0xa000)
        lib[:6] = b'\x7fELF\x02\x01'
        struct.pack_into('<Q', lib, 32, 64)
        struct.pack_into('<HH', lib, 54, 56, 6)
        for i, (off, va, size) in enumerate([(0x1000, 0x5c5000, 4096),
                (0x2000, 0xe35000, 16384), (0x6000, 0x14cb000, 4096),
                (0x7000, 0x2bfc000, 4096), (0x8000, 0x1bf8000, 4096), (0x9000, 0x19f5000, 4096)]):
            struct.pack_into('<IIQQQQQQ', lib, 64 + 56*i, 1, 5, off, va, 0, size, size, 4096)
        struct.pack_into('<i', lib, 0x1c38 + 14*4, 0xe35cd0 - 0xe355bc)
        offset = actions.Segments(lib).offset_of
        blocks = [(a, b, hashlib.sha256(lib[offset(a):offset(b)]).hexdigest())
                  for a, b, _ in actions.BLOCKS]
        entry = builder.patch_bootloader.LIB_ENTRY
        with TemporaryDirectory() as tmp:
            src, dst, custom = [Path(tmp) / name for name in ('in.apk', 'out.apk', 'custom.so')]
            custom.write_bytes(lib)
            with ZipFile(src, 'w') as archive:
                archive.writestr(entry, b'original')
                archive.writestr('classes3.dex', b'dex')
                for name in [*self.maps, 'AssetOnly']:
                    archive.writestr(f'assets/Data/Levels/{name}/Objects.level.bin', b'')
            def host(data, name):
                return data, dict(changes=[], source_sha256='', output_sha256='')
            with patch('nebulove.replacements', return_value={}), patch.object(
                    actions, 'BLOCKS', blocks), patch.object(
                    builder.room_http, 'patch', side_effect=lambda data: data), patch.object(
                    builder.patch_dex_host, 'patch_dex_host', return_value=(b'dex', {})), patch.object(
                    builder.patch_bootloader, 'build_patched_library', host):
                with self.assertRaisesRegex(ValueError, 'missing RoomHttp'):
                    builder.build(src, dst, 'https://live.example.com', bootloader_so=custom)
                dex = Path(tmp) / 'new.dex'
                dex.write_bytes(b'Lcom/tgc/sky/ui/RoomHttp;\0')
                with self.assertRaisesRegex(ValueError, 'missing RoomHttp'):
                    builder.build(src, dst, 'https://live.example.com', bootloader_so=custom, dex=dex)
                dex.write_bytes(b'Lcom/tgc/sky/ui/RoomHttp;\0:443/room/ws\0')
                report = builder.build(src, dst, 'https://live.example.com', bootloader_so=custom, dex=dex)
            self.assertTrue(report['private_actions']['apk_verified'])
            self.assertEqual(report['private_actions']['maps'], len(self.maps))
            with ZipFile(dst) as archive:
                output = archive.read(entry)
            for pc, target in [(0xe35cd0, 0xe38348), (0xe38360, 0xe383dc),
                               (0xe3844c, 0xe38954), (0x14cb3c8, self.start)]:
                word = struct.unpack_from('<I', output, offset(pc))[0]
                self.assertEqual(word, 0x14000000 | (((target-pc)//4) & 0x3ffffff))
            self.assertEqual(output[offset(self.start):offset(self.start)+len(self.code)], self.code)
            with self.assertRaisesRegex(ValueError, 'changed during packaging'):
                actions.verify_output(dst, lib, entry)

    def test_picker_commands(self):
        for name, (_, points) in picker.catalog().items():
            for point in points:
                text = f'/tp {name} {point}'
                self.assertEqual(self.send(text), [name, 'White', '' if point == '0' else point, 'dispatch', 'sent'], text)

    def test_picker_hook(self):
        method = ('.method private submitText(Landroid/widget/TextView;)V\n'
                  '    iget-boolean v2, p0, Lcom/tgc/sky/ui/TextField;->m_isCallbackTextfield:Z\n'
                  f'    {picker.CALL}\n.end method')
        patched = picker.inject(method)
        self.assertIn(picker.HOOK, patched)
        for invalid in (patched, method.replace(picker.CALL, ''), method.replace(picker.CALL, picker.CALL * 2)):
            with self.assertRaises(ValueError):
                picker.inject(invalid)

    def test_dress(self):
        for slot in (0, 1, 2, 3, 8):
            self.assertEqual(self.send(f'/dr {slot}'), [slot, 'open', 'discard'])
        for text in ('/dr', '/dr ', '/dr 4', '/dr 80', '/dr 2 ', '/dr -1'):
            self.assertEqual(self.send(text), ['discard'])
        self.assertEqual(self.send('/dr 2', busy=True), ['discard'])
        self.assertEqual(self.send('/dress'), ['normal'])

    def test_chat(self):
        for text in ('你好', 'hello', 'x/tp Dawn 0', '/tpa'):
            self.assertEqual(self.send(text), ['normal'])

    def test_invalid(self):
        for text in ('/tp', '/tp dawn 0', '/tp Dawn ', '/tp Dawn', '/tp Dawn 0 extra', '/tp Dawn ' + 'x'*65):
            self.assertEqual(self.send(text), ['discard'])


if __name__ == '__main__':
    unittest.main()
