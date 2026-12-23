import struct
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import radio_mixer as mixer
from build_private_client import RADIO_ENTRY, _verify_radio_offset, rewrite_entries
from teleport_picker import inject_radio, payload_files


class D8OutputTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.decoded = Path(tmp.name)
        self.ui = self.decoded / 'com/tgc/sky/ui'
        self.ui.mkdir(parents=True)
        self.classes = ['ChatCommands', 'NetHealth', 'TeleportPicker', 'TeleportMaps', 'Radio', 'RadioIO',
                        'RadioLyrics', 'RoomHttp', 'Radio$$ExternalSyntheticLambda0', 'TeleportPicker$1']
        for name in self.classes:
            (self.ui / (name + '.smali')).touch()

    def test_skip_r8_metadata_but_keep_lambda_implementations(self):
        annotations = self.decoded / 'com/android/tools/r8/annotations'
        annotations.mkdir(parents=True)
        (annotations / 'LambdaMethod.smali').touch()
        self.assertCountEqual([f.stem for f in payload_files(self.decoded)], self.classes)

    def test_unexpected_classes_still_rejected(self):
        for path in ('com/android/tools/r8/LambdaMethod.smali', 'com/tgc/sky/ui/Other.smali'):
            with self.subTest(path=path):
                extra = self.decoded / path
                extra.parent.mkdir(parents=True, exist_ok=True)
                extra.touch()
                with self.assertRaisesRegex(ValueError, 'unexpected D8 output'):
                    payload_files(self.decoded)
                extra.unlink()

    def test_synthetic_class_does_not_replace_required_class(self):
        (self.ui / 'Radio.smali').unlink()
        with self.assertRaisesRegex(ValueError, 'missing picker or radio classes'):
            payload_files(self.decoded)


class RadioTest(unittest.TestCase):
    def test_bridge_added_once_stored_and_page_aligned(self):
        with tempfile.TemporaryDirectory() as tmp:
            src, dst = Path(tmp) / 'in.apk', Path(tmp) / 'out.apk'
            with zipfile.ZipFile(src, 'w') as z:
                z.writestr('classes3.dex', b'dex')
            rewrite_entries(src, dst, {RADIO_ENTRY: b'bridge'})
            with zipfile.ZipFile(dst) as z:
                info = z.getinfo(RADIO_ENTRY)
                self.assertEqual(info.compress_type, zipfile.ZIP_STORED)
                self.assertEqual(_verify_radio_offset(dst, info), 16384)
                self.assertEqual(z.read(RADIO_ENTRY), b'bridge')
            with self.assertRaises(ValueError):
                rewrite_entries(dst, src, {RADIO_ENTRY: b'bad'})

    def test_bridge_after_zip64_offset_limit(self):
        with tempfile.TemporaryDirectory() as tmp:
            src, dst = Path(tmp) / 'in.apk', Path(tmp) / 'out.apk'
            with zipfile.ZipFile(src, 'w') as z:
                for name in ('a', 'b'):
                    z.writestr(name, bytes(1300))
            # Only the cumulative offset, not any entry size, crosses the limit.
            with patch.object(zipfile, 'ZIP64_LIMIT', 2048):
                rewrite_entries(src, dst, {RADIO_ENTRY: b'bridge'})
            with zipfile.ZipFile(dst) as z:
                info = z.getinfo(RADIO_ENTRY)
                self.assertGreater(info.header_offset, 2048)
                pos = _verify_radio_offset(dst, info)
                self.assertEqual(pos % 16384, 0)
                self.assertEqual(dst.read_bytes()[pos:pos + info.file_size], b'bridge')

    def test_unaligned_bridge_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            apk = Path(tmp) / 'unaligned.apk'
            with zipfile.ZipFile(apk, 'w') as z:
                z.writestr(RADIO_ENTRY, b'bridge')
            with zipfile.ZipFile(apk) as z:
                with self.assertRaisesRegex(ValueError, 'radio bridge not mmap aligned'):
                    _verify_radio_offset(apk, z.getinfo(RADIO_ENTRY))

    def test_lifecycle_and_login_hooks_fail_closed(self):
        activity = ''.join(f'.method protected on{event}()V\n'
                           f'    invoke-super {{p0}}, Lcom/tgc/sky/TGCNativeActivity;->on{event}()V\n'
                           '.end method\n' for event in ['Resume', 'Pause'])
        oauth = ('.method private OnAccountSuccess(' + 'Ljava/lang/String;' * 4 + ')V\n'
                 '    iget-object v0, p0, Lcom/tgc/sky/accounts/OAuth;->m_activity:Lcom/tgc/sky/GameActivity;\n'
                 '    invoke-direct/range {v1 .. v6}, Lcom/tgc/sky/accounts/OAuth$4;-><init>()V\n.end method')
        a, o = inject_radio(activity, oauth)
        self.assertEqual(a.count('Radio;->'), 2)
        self.assertEqual(a.count('RoomHttp;->start()V'), 1)
        self.assertIn('invoke-static {p3}, Lcom/tgc/sky/ui/Radio;->login(', o)
        with self.assertRaises(ValueError):
            inject_radio(a, o)
        with self.assertRaises(ValueError):
            inject_radio(activity, oauth.replace('v0', 'v1'))

    def test_gain_code(self):
        # Compare the assembled stub to independently decoded ARM64 words.
        try:
            from keystone import Ks, KS_ARCH_ARM64, KS_MODE_LITTLE_ENDIAN
        except ImportError:
            self.skipTest('requires workflow keystone-engine')
        asm = Ks(KS_ARCH_ARM64, KS_MODE_LITTLE_ENDIAN)
        code = bytes(asm.asm(mixer.MIX, addr=mixer.CAVE)[0])
        self.assertEqual(struct.unpack('<11I', code), (
            0xb9400289, 0x528ea9aa, 0x72ad2e6a, 0x6b0a013f, 0x540000c1,
            0x900150a9, 0xbd4a5121, 0x1e2e1002, 0x1e213841, 0x1e210800, 0x147ab131))


class OverlayContractTest(unittest.TestCase):
    def test_overlay_font_lyrics_debounce_and_offline_contracts(self):
        here = Path(__file__).resolve().parent
        chat = (here / 'ChatCommands.java').read_text(encoding='utf-8')
        health = (here / 'NetHealth.java').read_text(encoding='utf-8')
        lyrics = (here / 'RadioLyrics.java').read_text(encoding='utf-8')
        room = (here / 'RoomHttp.java').read_text(encoding='utf-8')

        self.assertIn('"/health auto".equals(text)', chat)
        self.assertIn('NetHealth.MODE_AUTO', chat)

        self.assertIn('"♫ 广播中"', lyrics)
        self.assertIn('"♫ " + raw', lyrics)
        self.assertNotIn('View.GONE', lyrics)
        self.assertIn('setTypeface(NetHealth.typeface(activity))', lyrics)

        self.assertIn('MIN_SHOW_MS = 10_000L', health)
        self.assertIn('getIdentifier("lato_regular", "font"', health)
        self.assertIn('setTypeface(typeface(activity))', health)
        self.assertIn('ConnectivityManager', health)
        self.assertIn('roomFailed = true', health)
        self.assertIn('holdUntil = 0L', health)
        self.assertIn('holdUntil = now + MIN_SHOW_MS', health)
        self.assertIn('shouldTick()', health)

        self.assertIn('stop(true);', room)
