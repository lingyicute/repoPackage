#!/usr/bin/env python3
"""Assemble the private-server client APK in one pass.

Prepare replacements in memory, stream to a temporary archive, verify it,
then publish it atomically. Signing is left to apksigner.
"""
import argparse
import json
import re
import shutil
import struct
import sys
import zipfile
from collections import Counter
from tempfile import TemporaryDirectory
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import patch_bootloader  # noqa: E402
import patch_dex_host  # noqa: E402
import room_http  # noqa: E402

BADGE_ENTRY = "assets/Data/Images/Bin/ETC2/UiAccountSteamBadge.ktx"
LOCAL_BADGE_ENTRY = "assets/Data/Images/Bin/ETC2/UiAccountLocalBadge.ktx"
LOGO_ENTRY = "assets/Data/Images/Bin/ETC2/UILogo.ktx"


RADIO_ENTRY = "lib/arm64-v8a/libradio_gain.so"
SO_ALIGN = 16384   # original sample: every .so starts on a 16 KiB boundary
DEFAULT_ALIGN = 4  # zipalign default for other stored entries (resources.arsc needs 4)


def _align_for(name: str) -> int:
    return SO_ALIGN if name.endswith(".so") else DEFAULT_ALIGN


def _alignment_extra(position: int, header_len: int, align: int) -> bytes:
    """Padding 'extra' field so the entry data starts on an `align` boundary.

    `position` is where the local header will be written, `header_len` its
    length without padding.  Uses the same 0xD935 record zipalign writes:
    id(2) size(2) alignment-multiple(2) zero padding.

    The alignment-multiple field MUST be filled in.  apksigner (apksig) reads
    it back and, when it is 0, treats the entry as "no alignment needed" and
    copies it verbatim while re-padding its neighbours, which shifts every
    .so off its 16 KiB boundary.  Android then rejects the package with
    "Failed to extract native libraries, res=-2" (INSTALL_FAILED_INVALID_APK:
    extractNativeLibs=false needs page-aligned, STORED .so entries).
    """
    pad = (-(position + header_len)) % align
    if pad == 0:
        return b""
    while pad < 6:            # id + size + multiple = 6 bytes minimum
        pad += align
    return struct.pack("<HHH", 0xD935, pad - 4, align) + bytes(pad - 6)


def _data_offset(apk: Path, info: zipfile.ZipInfo) -> int:
    # ZipInfo.extra comes from the central directory. For entries past the
    # ZIP64 limit it can include an offset record absent from the local header.
    with apk.open('rb') as raw:
        raw.seek(info.header_offset)
        header = raw.read(30)
    if len(header) != 30 or header[:4] != b'PK\x03\x04':
        raise ValueError(f'invalid local header: {info.filename}')
    name_len, extra_len = struct.unpack_from('<HH', header, 26)
    return info.header_offset + 30 + name_len + extra_len


def _verify_radio_offset(apk: Path, info: zipfile.ZipInfo) -> int:
    pos = _data_offset(apk, info)
    if pos % SO_ALIGN or info.compress_type != zipfile.ZIP_STORED:
        raise ValueError('radio bridge not mmap aligned')
    return pos


def rewrite_entries(src: Path, dst: Path, replacements: dict) -> None:
    """Copy `src` to `dst` swapping `replacements`, keeping STORED entries aligned.

    The sample declares extractNativeLibs=false, so every .so must stay
    STORED and page aligned, and resources.arsc must stay 4-byte aligned;
    a plain zipfile rewrite loses both (the original layout is restored here
    so the result no longer depends on a later `zipalign -p` run).
    """
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(dst, "w", allowZip64=True) as zout:
        names = Counter(zin.namelist())
        for entry in replacements:
            if entry == RADIO_ENTRY and not names[entry]:
                continue
            if names[entry] != 1 or entry == RADIO_ENTRY:
                raise ValueError(f"expected one APK entry: {entry}")
        entries = zin.infolist()
        if RADIO_ENTRY in replacements:
            entries = [*entries, zipfile.ZipInfo(RADIO_ENTRY)]
        for info in entries:
            zi = zipfile.ZipInfo(info.filename, date_time=info.date_time)
            stored = info.filename.endswith(".so") or info.filename == "resources.arsc"
            zi.compress_type = zipfile.ZIP_STORED if stored else info.compress_type
            zi.external_attr = info.external_attr
            zi.internal_attr = info.internal_attr
            zi.create_system = info.create_system
            data = replacements.get(info.filename)
            size = len(data) if data is not None else info.file_size
            # zip64 local header only for entries that really need it
            big = data is None and size >= (1 << 30)
            if zi.compress_type == zipfile.ZIP_STORED and not info.is_dir():
                name_len = len(info.filename.encode("utf-8"))
                header_len = 30 + name_len + (20 if big else 0)
                zi.extra = _alignment_extra(zout.fp.tell(), header_len, _align_for(info.filename))
            if data is not None:
                zout.writestr(zi, data)
            else:
                with zin.open(info, "r") as fin, zout.open(zi, "w", force_zip64=big) as fout:
                    shutil.copyfileobj(fin, fout, 8 * 1024 * 1024)


def account_hostname(origin: str) -> str:
    """Check the common limit of the DEX and native HTTPS slots before assembly."""
    host = origin.rstrip('/').removeprefix('https://')
    label = r'[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?'
    if not origin.startswith('https://') or not re.fullmatch(rf'live\.{label}(?:\.{label})+', host):
        raise patch_bootloader.PatchError('请填写 https://live.example.com 形式的地址，不带端口和路径')
    if len(host) > 31:
        raise patch_bootloader.PatchError('主机名不能超过 31 个 ASCII 字符（含 live.）')
    return host


def build(apk_in: Path, apk_out: Path, host: str, *, dex=None, arsc=None,
          badge_ktx=None, local_badge_ktx=None, logo_ktx=None,
          bootloader_so=None, patch_host=True, splash_dir=None, radio_so=None) -> dict:
    replacements = {}
    if radio_so is not None:
        if not patch_host or dex is None:
            raise ValueError('radio needs the private dex and native patches')
        bridge = Path(radio_so).read_bytes()
        if bridge[:6] != b'\x7fELF\x02\x01' or bridge[18:20] != b'\xb7\0' or b'Java_com_tgc_sky_ui_Radio_duck\0' not in bridge:
            raise ValueError('invalid arm64 radio bridge')
        replacements[RADIO_ENTRY] = bridge
    if splash_dir is not None:
        with zipfile.ZipFile(apk_in) as source:
            names = source.namelist()
        for name in ("logo.png", "logotext.png"):
            entry = f"res/drawable-nodpi-v4/{name}"
            if names.count(entry) != 1:
                raise ValueError(f"expected one APK entry: {entry}")
            png = (Path(splash_dir) / name).read_bytes()
            if not png.startswith(b"\x89PNG\r\n\x1a\n"):
                raise ValueError(f"invalid PNG: {name}")
            replacements[entry] = png
    if dex is not None:
        replacements["classes3.dex"] = Path(dex).read_bytes()
    if arsc is not None:
        replacements["resources.arsc"] = Path(arsc).read_bytes()
    if badge_ktx is not None:
        replacements[BADGE_ENTRY] = Path(badge_ktx).read_bytes()
    if local_badge_ktx is not None:
        replacements[LOCAL_BADGE_ENTRY] = Path(local_badge_ktx).read_bytes()
    if logo_ktx is not None:
        replacements[LOGO_ENTRY] = Path(logo_ktx).read_bytes()
    if bootloader_so is not None:
        replacements[patch_bootloader.LIB_ENTRY] = Path(bootloader_so).read_bytes()
    if apk_in.resolve() == apk_out.resolve() or (apk_out.exists() and apk_in.samefile(apk_out)):
        raise patch_bootloader.PatchError("output must differ from source")
    dex_report = None
    fast_login_report = None
    if patch_host:
        # The account host is BuildConfig.SKY_SERVER_HOSTNAME in classes3.dex
        # (used for REST, WebSocket and the web-login URL).  Patch it in the
        # dex that will actually ship (the replacement if one was given).
        hostname = account_hostname(host)
        dex_bytes = replacements.get("classes3.dex", b"")
        if b'Lcom/tgc/sky/ui/RoomHttp;\0' not in dex_bytes or b':443/room/ws\0' not in dex_bytes:
            raise ValueError('WSS rooms require --dex rebuilt with teleport_picker.py (missing RoomHttp WSS bridge)')
        try:
            replacements["classes3.dex"], dex_report = patch_dex_host.patch_dex_host(dex_bytes, hostname)
        except patch_dex_host.DexPatchError as exc:
            raise patch_bootloader.PatchError(str(exc)) from exc
        import fast_login
        import private_actions
        levels = private_actions.apk_levels(apk_in)
        with zipfile.ZipFile(apk_in) as archive:
            import nebulove
            replacements.update(nebulove.replacements(archive))
        entry = patch_bootloader.LIB_ENTRY
        if entry not in replacements:
            with zipfile.ZipFile(apk_in) as archive:
                if archive.namelist().count(entry) != 1:
                    raise ValueError(f"expected one APK entry: {entry}")
                replacements[entry] = archive.read(entry)
        # Use the actual UI-customized library, before host/gameplay edits.
        actions_lib = private_actions.patch(replacements[entry], radio=radio_so is not None)
        actions_lib = room_http.patch(actions_lib)
        actions_lib, fast_login_report = fast_login.patch(actions_lib)
        replacements[entry], patch_report = patch_bootloader.build_patched_library(actions_lib, host)

    report = {"replaced_entries": sorted(replacements)}
    if dex_report:
        report["dex_host"] = dex_report
    if fast_login_report:
        report["fast_login"] = fast_login_report
    with TemporaryDirectory(dir=apk_out.parent) as temp:
        staged = Path(temp) / "output.apk"
        if replacements:
            rewrite_entries(apk_in, staged, replacements)
        else:
            shutil.copyfile(apk_in, staged)
        with zipfile.ZipFile(staged) as archive:
            bad = archive.testzip()
            if bad is not None:
                raise ValueError(f"output APK failed CRC check at {bad}")
            for name, data in replacements.items():
                if archive.read(name) != data:
                    raise ValueError(f"replacement mismatch: {name}")
            if radio_so is not None:
                import radio_mixer
                pos = _verify_radio_offset(staged, archive.getinfo(RADIO_ENTRY))
                off = patch_bootloader.Segments(actions_lib).offset_of(radio_mixer.CALL)
                actual = replacements[entry]
                if actual[off:off+4] != actions_lib[off:off+4] or actual[:624] != actions_lib[:624]:
                    raise ValueError('radio mixer changed during packaging')
                report['radio'] = {'bridge_offset': pos, 'mixer_verified': True}
            if patch_host:
                info = archive.getinfo(entry)
                report["bootloader"] = {
                    "room_transport": "wss",
                    "changes": patch_report["changes"],
                    "source_sha256": patch_report["source_sha256"],
                    "output_library_sha256": patch_report["output_sha256"],
                    "library_data_offset": _data_offset(staged, info),
                    "crc32": hex(info.CRC),
                }
        if patch_host:
            private_actions.verify_output(staged, actions_lib, entry)
            report["private_actions"] = {"new_to_sky": "no", "command": "/tp", "wardrobe": "/dr",
                                         "maps": len(levels), "apk_verified": True}
        staged.replace(apk_out)
    return report


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--apk", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--host", default="", help="public origin, e.g. https://sky.example.com")
    parser.add_argument("--dex", help="replacement classes3.dex (see hide_login_types.py)")
    parser.add_argument("--arsc", help="replacement resources.arsc (see rename_login_entry.py)")
    parser.add_argument("--badge-ktx", help="replacement UiAccountSteamBadge.ktx (see make_texture_ktx.py)")
    parser.add_argument("--local-badge-ktx", help="replacement UiAccountLocalBadge.ktx (see make_texture_ktx.py)")
    parser.add_argument("--splash-dir", help="directory with Android logo.png and logotext.png")
    parser.add_argument("--logo-ktx", help="replacement UILogo.ktx (see make_texture_ktx.py)")
    parser.add_argument("--radio-so", help="arm64 JNI music gain bridge")
    parser.add_argument("--bootloader-so", help="replacement libBootloader.so (e.g. --shop-url patched)")
    parser.add_argument("--no-bootloader-patch", action="store_true",
                        help="skip host, settings and gameplay patches")
    args = parser.parse_args(argv)
    if not args.no_bootloader_patch and not args.host:
        parser.error("--host is required unless --no-bootloader-patch")
    try:
        report = build(
            Path(args.apk), Path(args.out), args.host,
            dex=args.dex, arsc=args.arsc, badge_ktx=args.badge_ktx,
            local_badge_ktx=args.local_badge_ktx, logo_ktx=args.logo_ktx, splash_dir=args.splash_dir,
            bootloader_so=args.bootloader_so, radio_so=args.radio_so,
            patch_host=not args.no_bootloader_patch,
        )
    except (patch_bootloader.PatchError, zipfile.BadZipFile, OSError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(report, indent=2))
    print("Now zipalign + sign the output before installing (apksigner).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
