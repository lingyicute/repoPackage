"""Stdlib only. Run: python3 -m unittest test_check_arsc_strings (from tools/client_patch)."""
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import check_arsc_strings as chk

ASSETS = Path(__file__).resolve().parents[2] / "assets"
ARSC = ASSETS / "resources.arsc"
XML = ASSETS / "TGC-zh-rCN.merged.xml"


class Unescape(unittest.TestCase):
    def test_escapes(self):
        self.assertEqual(chk.android_unescape(r"a\nb\tc\\d\'e\"f\@g\?h"), "a\nb\tc\\d'e\"f@g?h")
        self.assertEqual(chk.android_unescape(r"\???"), "???")
        self.assertEqual(chk.android_unescape(r"\u0041\u4e2d"), "A中")
        self.assertEqual(chk.android_unescape("end\\"), "end\\")

    def test_bad_unicode_escape(self):
        with self.assertRaises(chk.XmlError):
            chk.android_unescape(r"\u12")


class XmlLoading(unittest.TestCase):
    def write(self, tmp, body):
        p = Path(tmp) / "v.xml"
        p.write_text(f"<?xml version='1.0' encoding='utf-8' ?>\n<resources>{body}</resources>", encoding="utf-8")
        return p

    def test_kinds(self):
        with TemporaryDirectory() as tmp:
            p = self.write(tmp, '<string name="a">&lt;b&gt;x&lt;/b&gt;\\n</string><string name="r">@android:string/ok</string>')
            self.assertEqual(chk.load_xml_strings(p), {"a": ("str", "<b>x</b>\n"), "r": ("ref", "@android:string/ok")})

    def test_duplicate_and_markup_rejected(self):
        with TemporaryDirectory() as tmp:
            with self.assertRaises(chk.XmlError):
                chk.load_xml_strings(self.write(tmp, '<string name="a">1</string><string name="a">2</string>'))
            with self.assertRaises(chk.XmlError):
                chk.load_xml_strings(self.write(tmp, '<string name="a">x<b>y</b></string>'))


class Compare(unittest.TestCase):
    def test_reports_every_kind_of_difference(self):
        xml = {"same": ("str", "x"), "diff": ("str", "x"), "only_xml": ("str", "x"),
               "ref": ("ref", "@android:string/ok"), "badref": ("ref", "@android:string/ok")}
        arsc = {"same": ("str", "x"), "diff": ("str", "y"), "only_arsc": ("str", "x"),
                "ref": ("ref", 0x0104000A), "badref": ("ref", 0x7F010000)}
        text = "\n".join(chk.compare_strings(xml, arsc))
        for name in ("diff", "only_xml", "only_arsc", "badref"):
            self.assertIn(name, text)
        self.assertNotIn("same", text)
        self.assertNotIn("\nref:", "\n" + text)

    def test_table_compare(self):
        a = ({127: "p"}, {0x7F010000: "string/a"})
        self.assertEqual(chk.compare_tables(a, a), [])
        self.assertTrue(chk.compare_tables(a, ({127: "p"}, {0x7F010001: "string/a"})))
        self.assertTrue(chk.compare_tables(a, ({127: "q"}, a[1])))


@unittest.skipUnless(ARSC.exists() and XML.exists(), "assets not checked out")
class RealAssets(unittest.TestCase):
    def test_modified_arsc_matches_merged_xml(self):
        count, problems = chk.check(ARSC, XML, "zh-rCN", ARSC)
        self.assertGreater(count, 10000)
        self.assertEqual(problems, [])

    def test_changed_xml_is_rejected(self):
        with TemporaryDirectory() as tmp:
            changed = Path(tmp) / "changed.xml"
            text = XML.read_text(encoding="utf-8")
            old = "&lt;b&gt;登录 梨のSky&lt;/b&gt;"
            self.assertEqual(text.count(old), 1)
            changed.write_text(text.replace(old, "&lt;b&gt;登录 别的服务器&lt;/b&gt;"), encoding="utf-8")
            _count, problems = chk.check(ARSC, changed, "zh-rCN")
            self.assertEqual(len(problems), 1)
            self.assertIn("account_select_type_steam", problems[0])

    def test_other_locale_does_not_match(self):
        _count, problems = chk.check(ARSC, XML, "zh-rTW")
        self.assertTrue(problems)


if __name__ == "__main__":
    unittest.main()
