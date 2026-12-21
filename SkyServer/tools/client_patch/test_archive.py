import tempfile
import unittest
import warnings
import zipfile
from pathlib import Path

from build_private_client import _data_offset, build, account_hostname
from patch_bootloader import PatchError


class ArchiveTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.source = Path(tmp.name) / 'in.apk'
        self.output = Path(tmp.name) / 'out.apk'
        self.arsc = Path(tmp.name) / 'resources.arsc'
        self.arsc.write_bytes(b'new')

    def assemble(self):
        return build(self.source, self.output, '', arsc=self.arsc, patch_host=False)

    def test_ambiguous_or_missing_replacement_keeps_previous_output(self):
        self.output.write_bytes(b'previous')
        for count in (0, 2):
            with warnings.catch_warnings(), zipfile.ZipFile(self.source, 'w') as z:
                warnings.simplefilter('ignore', UserWarning)
                for _ in range(count):
                    z.writestr('resources.arsc', b'old')
            with self.assertRaisesRegex(ValueError, 'expected one APK entry'):
                self.assemble()
            self.assertEqual(self.output.read_bytes(), b'previous')

    def test_alignment_and_no_collision_with_other_files(self):
        sibling = self.output.with_suffix('.rewritten.apk.tmp')
        sibling.write_bytes(b'keep')
        with zipfile.ZipFile(self.source, 'w', compression=zipfile.ZIP_DEFLATED) as z:
            z.writestr('resources.arsc', b'old')
            z.writestr('lib/arm64-v8a/libExample.so', b'lib')
        self.assemble()
        self.assertEqual(sibling.read_bytes(), b'keep')
        with zipfile.ZipFile(self.output) as z:
            self.assertEqual(z.read('resources.arsc'), b'new')
            for info in z.infolist():
                self.assertEqual(info.compress_type, zipfile.ZIP_STORED)
                offset = _data_offset(self.output, info)
                self.assertEqual(self.output.read_bytes()[offset:offset + info.file_size], z.read(info))
                self.assertEqual(offset % (16384 if info.filename.endswith('.so') else 4), 0)


class HostTest(unittest.TestCase):
    def test_common_slot_limit(self):
        host = 'live.' + 'a' * 22 + '.com'
        self.assertEqual(account_hostname('https://' + host), host)
        for url in ('https://' + host + 'x', 'http://live.example.com', 'https://live.example.com:443',
                    'https://live.-example.com', 'https://live.example.com/path'):
            with self.assertRaises(PatchError):
                account_hostname(url)
