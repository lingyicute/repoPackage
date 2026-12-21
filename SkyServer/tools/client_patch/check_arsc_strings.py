#!/usr/bin/env python3
"""Check whether a modified resources.arsc carries exactly the strings of a values XML.

The workflow keeps a hand-edited `assets/resources.arsc`.  It may only replace
the stock `resources.arsc` when its Chinese (zh-CN) `<string>` values are the
same as `assets/TGC-zh-rCN.merged.xml`; this tool does that comparison.

  * every `<string name=...>` of the XML must exist in the zh-CN configuration
    of the arsc, and the arsc must not carry any other string name there;
  * values are compared after the XML / Android unescaping (`&lt;`, `\\n`,
    `\\'`, `\\?`, `\\uXXXX` ...), without any whitespace folding;
  * a value written as a resource reference (`@android:string/ok`) must be a
    reference in the arsc too (and point into the right package).

With `--base` (the arsc taken from the source APK) the tool also verifies that
the replacement is drop-in compatible: same package id / name and exactly the
same resource id -> `type/name` table, since classes3.dex and libBootloader.so
refer to resources by id.

Exit status: 0 = match, 1 = mismatch / incompatible, 2 = unreadable input.

Usage:
  python3 check_arsc_strings.py --arsc assets/resources.arsc \\
      --xml assets/TGC-zh-rCN.merged.xml --locale zh-rCN [--base extract/resources.arsc]
"""
import argparse
import struct
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

from rename_login_entry import ArscError, parse_pool, _chunks, _u16, _u32

RES_TABLE = 0x0002
RES_STRING_POOL = 0x0001
RES_PACKAGE = 0x0200
RES_TYPE = 0x0201

TYPE_REFERENCE = 0x01
TYPE_ATTRIBUTE = 0x02
TYPE_STRING = 0x03

# Offsets inside a ResTable_package chunk (see rename_login_entry.find_entry_pool_strings)
PKG_ID = 8
PKG_NAME = 12
PKG_TYPE_STRINGS = 268
PKG_KEY_STRINGS = 276
PKG_HEADER_SIZE = 288


class XmlError(Exception):
    pass


# --------------------------------------------------------------------------- XML

def android_unescape(text: str) -> str:
    """Resolve the backslash escapes aapt applies to a string resource value."""
    out = []
    i = 0
    while i < len(text):
        ch = text[i]
        if ch != "\\" or i + 1 == len(text):
            out.append(ch)
            i += 1
            continue
        nxt = text[i + 1]
        if nxt == "n":
            out.append("\n")
        elif nxt == "t":
            out.append("\t")
        elif nxt == "u":
            digits = text[i + 2:i + 6]
            if len(digits) != 4 or any(c not in "0123456789abcdefABCDEF" for c in digits):
                raise XmlError(f"bad \\u escape in {text!r}")
            out.append(chr(int(digits, 16)))
            i += 6
            continue
        else:  # \\ \' \" \@ \? and unknown escapes: the character itself
            out.append(nxt)
        i += 2
    return "".join(out)


def load_xml_strings(path):
    """Return {name: ("ref", raw_text) | ("str", text)} for every <string>."""
    try:
        root = ET.parse(path).getroot()
    except ET.ParseError as exc:
        raise XmlError(f"cannot parse {path}: {exc}") from exc
    out = {}
    for node in root.findall("string"):
        name = node.get("name")
        if not name:
            raise XmlError("<string> without a name attribute")
        if name in out:
            raise XmlError(f"duplicate string name {name!r}")
        if len(node):
            raise XmlError(f"string {name!r} contains markup elements (styled text is unsupported)")
        raw = node.text or ""
        if raw[:1] in ("@", "?"):
            out[name] = ("ref", raw)
        else:
            out[name] = ("str", android_unescape(raw))
    return out


# -------------------------------------------------------------------------- ARSC

def _utf16_name(data, off, units=128):
    raw = data[off:off + units * 2].decode("utf-16le", "replace")
    return raw.split("\x00", 1)[0]


class Package:
    def __init__(self, data, off):
        self.off = off
        self.end = off + _u32(data, off + 4)
        self.id = _u32(data, off + PKG_ID)
        self.name = _utf16_name(data, off + PKG_NAME)
        self.types = [s.value for s in parse_pool(data, off + _u32(data, off + PKG_TYPE_STRINGS))]
        self.keys = [s.value for s in parse_pool(data, off + _u32(data, off + PKG_KEY_STRINGS))]


def parse_table(data):
    """Return (global_pool, [Package])."""
    if len(data) < 12 or _u16(data, 0) != RES_TABLE:
        raise ArscError("not a resources.arsc (ResTable)")
    table_end = min(_u32(data, 4), len(data))
    global_pool = None
    packages = []
    for off, typ, _hs, _size in _chunks(data, _u16(data, 2), table_end):
        if typ == RES_STRING_POOL and global_pool is None:
            global_pool = parse_pool(data, off)
        elif typ == RES_PACKAGE:
            packages.append(Package(data, off))
    if global_pool is None:
        raise ArscError("global string pool not found")
    return global_pool, packages


def iter_type_entries(data, off, header_size):
    """Yield (entry_index, absolute_entry_offset) of one ResTable_type chunk.

    Handles the plain u32 offset table as well as the sparse (0x01) and 16-bit
    (0x02) variants.
    """
    flags = data[off + 9]
    count = _u32(data, off + 12)
    start = _u32(data, off + 16)
    table = off + header_size
    if flags & 0x01:  # sparse: (index u16, offset/4 u16) pairs
        for i in range(count):
            idx, rel = struct.unpack_from("<HH", data, table + i * 4)
            yield idx, off + start + rel * 4
    elif flags & 0x02:  # 16-bit offsets, in units of 4 bytes
        for i in range(count):
            rel = _u16(data, table + i * 2)
            if rel != 0xFFFF:
                yield i, off + start + rel * 4
    else:
        for i in range(count):
            rel = _u32(data, table + i * 4)
            if rel != 0xFFFFFFFF:
                yield i, off + start + rel


def _locale_of(data, off):
    """(language, country) of a ResTable_type config, or None if it has other qualifiers."""
    cfg = off + 20
    size = _u32(data, cfg)
    raw = data[cfg:cfg + size]
    # size, mcc, mnc, language, country; everything after that must be unset
    if size < 12 or any(raw[4:8]) or any(raw[12:]):
        return None
    return raw[8:10].rstrip(b"\x00").decode("ascii", "replace"), raw[10:12].rstrip(b"\x00").decode("ascii", "replace")


def load_arsc_strings(data, locale):
    """Return {name: ("str", text) | ("ref", res_id) | ("other", type) | ("bag", None)}.

    `locale` is "zh-rCN" / "zh-CN" style.
    """
    lang, _, country = locale.replace("_", "-").partition("-")
    country = country[1:] if country.startswith("r") and len(country) == 3 else country
    global_pool, packages = parse_table(data)
    out = {}
    matched = 0
    for pkg in packages:
        if "string" not in pkg.types:
            continue
        string_type = pkg.types.index("string") + 1
        for off, typ, hs, _size in _chunks(data, pkg.off + PKG_HEADER_SIZE, pkg.end):
            if typ != RES_TYPE or data[off + 8] != string_type:
                continue
            if _locale_of(data, off) != (lang, country):
                continue
            matched += 1
            for _idx, eo in iter_type_entries(data, off, hs):
                name = pkg.keys[_u32(data, eo + 4)]
                if name in out:
                    raise ArscError(f"string {name!r} defined twice for {locale}")
                if _u16(data, eo + 2) & 0x0001:  # FLAG_COMPLEX
                    out[name] = ("bag", None)
                    continue
                dtype = data[eo + 11]
                value = _u32(data, eo + 12)
                if dtype == TYPE_STRING:
                    out[name] = ("str", global_pool[value].value)
                elif dtype in (TYPE_REFERENCE, TYPE_ATTRIBUTE):
                    out[name] = ("ref", value)
                else:
                    out[name] = ("other", dtype)
    if matched != 1:
        raise ArscError(f"expected exactly one pure {locale} string configuration, found {matched}")
    return out


def resource_table(data):
    """Return ({package_id: name}, {res_id: 'type/key'}) over every config."""
    _pool, packages = parse_table(data)
    names = {}
    ids = {}
    for pkg in packages:
        names[pkg.id] = pkg.name
        for off, typ, hs, _size in _chunks(data, pkg.off + PKG_HEADER_SIZE, pkg.end):
            if typ != RES_TYPE:
                continue
            type_id = data[off + 8]
            for idx, eo in iter_type_entries(data, off, hs):
                rid = (pkg.id << 24) | (type_id << 16) | idx
                ids[rid] = f"{pkg.types[type_id - 1]}/{pkg.keys[_u32(data, eo + 4)]}"
    return names, ids


# ---------------------------------------------------------------------- compare

def compare_strings(xml_strings, arsc_strings):
    """Return a list of human readable differences (empty = identical)."""
    problems = []
    for name in sorted(set(xml_strings) - set(arsc_strings)):
        problems.append(f"{name}: in XML, missing from arsc")
    for name in sorted(set(arsc_strings) - set(xml_strings)):
        problems.append(f"{name}: in arsc, missing from XML")
    for name in sorted(set(xml_strings) & set(arsc_strings)):
        xkind, xval = xml_strings[name]
        akind, aval = arsc_strings[name]
        if xkind == "ref":
            want_pkg = 0x01 if xval.startswith(("@android:", "?android:")) else 0x7F
            if akind != "ref":
                problems.append(f"{name}: XML has reference {xval!r}, arsc has {akind}")
            elif aval >> 24 != want_pkg:
                problems.append(f"{name}: reference {xval!r} resolves to {aval:#010x} in arsc")
        elif akind != "str":
            problems.append(f"{name}: XML has text, arsc has {akind}")
        elif xval != aval:
            problems.append(f"{name}: XML {xval[:60]!r} != arsc {aval[:60]!r}")
    return problems


def compare_tables(base, new):
    problems = []
    base_names, base_ids = base
    new_names, new_ids = new
    if base_names != new_names:
        problems.append(f"package ids/names differ: {base_names} vs {new_names}")
    for rid in sorted(set(base_ids) - set(new_ids)):
        problems.append(f"{rid:#010x} {base_ids[rid]}: missing from modified arsc")
    for rid in sorted(set(new_ids) - set(base_ids)):
        problems.append(f"{rid:#010x} {new_ids[rid]}: not in the stock arsc")
    for rid in sorted(set(base_ids) & set(new_ids)):
        if base_ids[rid] != new_ids[rid]:
            problems.append(f"{rid:#010x}: stock {base_ids[rid]} vs modified {new_ids[rid]}")
    return problems


def check(arsc_path, xml_path, locale, base_path=None):
    """Return (xml_count, problems)."""
    data = Path(arsc_path).read_bytes()
    xml_strings = load_xml_strings(xml_path)
    problems = compare_strings(xml_strings, load_arsc_strings(data, locale))
    if base_path is not None:
        problems += compare_tables(resource_table(Path(base_path).read_bytes()), resource_table(data))
    return len(xml_strings), problems


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--arsc", required=True, help="modified resources.arsc")
    parser.add_argument("--xml", required=True, help="values XML to compare with")
    parser.add_argument("--locale", default="zh-rCN", help="arsc configuration to compare (default zh-rCN)")
    parser.add_argument("--base", help="stock resources.arsc; also require identical resource ids")
    parser.add_argument("--max-report", type=int, default=20, help="differences to print")
    args = parser.parse_args(argv)
    try:
        count, problems = check(args.arsc, args.xml, args.locale, args.base)
    except (ArscError, XmlError, OSError, struct.error, IndexError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    if problems:
        print(f"MISMATCH: {len(problems)} difference(s) between {args.arsc} and {args.xml}")
        for line in problems[:args.max_report]:
            print(f"  {line}")
        if len(problems) > args.max_report:
            print(f"  ... {len(problems) - args.max_report} more")
        return 1
    extra = " and the resource id table matches the stock arsc" if args.base else ""
    print(f"OK: all {count} {args.locale} strings of {args.arsc} equal {args.xml}{extra}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
