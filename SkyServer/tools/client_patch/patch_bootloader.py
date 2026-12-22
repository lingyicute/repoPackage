#!/usr/bin/env python3
"""Point a Sky 0.35.6 (433304) client at a self-hosted server.

Method (verified against the real 0.35.6 sample SkyCotL-run3.apk): the
official URLs that are *not* derived from the Java hostname live in unique,
tightly packed slots inside libBootloader.so (skynet, support, StarWatch
OTP create/revoke).  Each is rewritten in place, inside its own slot only.
The account host itself is patched in classes3.dex (patch_dex_host.py).
--host also hides News, Support, NFC and Social, skips crab/krill damage and tunes hover/glide boosts.
--shop-url additionally rewrites the hard-coded ThatSkyShop link slot.

Modes:
  --verify-so LIB            check a libBootloader.so against the 0.35.6 layout
  --so IN --so-out OUT       patch an extracted libBootloader.so
                             (requires --host and/or --shop-url)
  --apk IN --apk-out OUT     patch the .so entry inside an APK copy
                             (in place, same layout; re-sign afterwards)

The patched APK is NOT signed by this tool.  After patching, zipalign and
sign it with your own key (apksigner) before installing.
"""
import argparse
import hashlib
import json
import shutil
import struct
import sys
import zipfile
import zlib
from dataclasses import dataclass
from pathlib import Path

LIB_ENTRY = "lib/arm64-v8a/libBootloader.so"

SKYNET_OLD = b"http://skynet.radiance.thatgamecompany.com/"
SUPPORT_OLD = b"http://%s.support.radiance.thatgamecompany.com/admin/players/player/%s/change/"
OTP_CREATE_OLD = b"https://%s.radiance.thatgamecompany.com/starwatch/auth/api/v1/otp/create"
OTP_REVOKE_OLD = b"https://%s.radiance.thatgamecompany.com/starwatch/auth/api/v1/otp/revoke"
SHOP_URL_OLD = b"https://www.thatskyshop.com/%s?utm_source=game&utm_campaign=game&utm_medium=%s"
MAIN_TEMPLATE = b"https://%s"
WS_TEMPLATE = b"https://%s/account/ws"
# The original template is formatted with snprintf(buf, 0x100, fmt, env, player_id)
# (call site 0x239fd68).  Our replacement has no environment placeholder, so the
# player id must be addressed positionally (bionic supports %N$s); a plain "%s"
# would print the environment name instead of the player id.
SUPPORT_PATH = b"/admin/players/player/%2$s/change/"


class PatchError(Exception):
    pass


@dataclass(frozen=True)
class Redirect:
    pc: int                 # virtual address of the ADRP/ADD pair
    expected: bytes         # string the pair must currently point at
    target_slot: str        # "main" (host slot) or "skynet" (ws slot)


# The four references verified on the 0.35.6 fused sample.
DEFAULT_REDIRECTS = (
    Redirect(0xF29CEC, MAIN_TEMPLATE, "main"),
    Redirect(0xF2A7A8, MAIN_TEMPLATE, "main"),
    Redirect(0xF90168, WS_TEMPLATE, "skynet"),
    Redirect(0x1ED8F84, SKYNET_OLD, "main"),
)


class Segments:
    """PT_LOAD segments of an ELF64, for VA<->file-offset mapping."""

    def __init__(self, data: bytes):
        if len(data) < 64 or data[:4] != b"\x7fELF" or data[4] != 2 or data[5] != 1:
            raise PatchError("not a little-endian ELF64 file")
        (e_phoff,) = struct.unpack_from("<Q", data, 32)
        e_phentsize, e_phnum = struct.unpack_from("<HH", data, 54)
        self.loads = []
        for i in range(e_phnum):
            off = e_phoff + i * e_phentsize
            if off + 56 > len(data):
                raise PatchError("program header out of bounds")
            p_type, _flags, p_offset, p_vaddr, _p_paddr, p_filesz, *_rest = (
                struct.unpack_from("<IIQQQQQQ", data, off)
            )
            if p_type == 1 and p_filesz:
                self.loads.append((p_offset, p_vaddr, p_filesz))

    def va_of(self, offset: int) -> int:
        for p_offset, p_vaddr, p_filesz in self.loads:
            if p_offset <= offset < p_offset + p_filesz:
                return p_vaddr + (offset - p_offset)
        raise PatchError(f"file offset {offset:#x} is not in any PT_LOAD segment")

    def offset_of(self, va: int) -> int:
        for p_offset, p_vaddr, p_filesz in self.loads:
            if p_vaddr <= va < p_vaddr + p_filesz:
                return p_offset + (va - p_vaddr)
        raise PatchError(f"virtual address {va:#x} is not in any PT_LOAD segment")


def unique_string_offset(data: bytes, needle: bytes, label: str) -> int:
    if b"\0" in needle:
        raise PatchError(f"{label}: internal needle contains NUL")
    hits = data.count(needle + b"\0")
    if hits != 1:
        raise PatchError(f"{label}: expected exactly one NUL-terminated copy, found {hits}: {needle!r}")
    return data.index(needle + b"\0")


def put_in_slot(library: bytearray, offset: int, slot_len: int, new: bytes, label: str,
                changes: list) -> None:
    if len(new) > slot_len:
        raise PatchError(
            f"{label}: host does not fit the {slot_len}-byte slot "
            f"(needs {len(new)}); use a shorter hostname")
    library[offset:offset + slot_len + 1] = new + bytes(slot_len + 1 - len(new))
    changes.append({"type": "string", "label": label, "offset": offset, "new": new.decode("utf-8", "replace")})


def pair_target(pc: int, adrp: int, add: int) -> int:
    imm = ((adrp >> 29) & 3) | (((adrp >> 5) & 0x7FFFF) << 2)
    if imm & (1 << 20):
        imm -= 1 << 21
    return (pc & ~0xFFF) + (imm << 12) + ((add >> 10) & 0xFFF)


def read_pair(data: bytes, segments: Segments, pc: int) -> tuple[int, int]:
    off = segments.offset_of(pc)
    adrp, add = struct.unpack_from("<II", data, off)
    if adrp & 0x9F000000 != 0x90000000 or add & 0xFFC00000 != 0x91000000:
        raise PatchError(f"{pc:#x}: not an ADRP/ADD pair")
    if (adrp & 31) != ((add >> 5) & 31):
        raise PatchError(f"{pc:#x}: ADRP/ADD register mismatch")
    return adrp, add


# ARM64 433304: (label, range start VA, range end VA, BL-to-NOP VA, SHA-256).
# Both AccountServerClient host setup paths splice ".ws" after the first '.' of
# BuildConfig.SKY_SERVER_HOSTNAME into +0xb0 (used for https://%s/account/ws at
# 0x1ad52cc -> 0xf90018). NOPing the ".ws" strlcat keeps WS on the same host.
WS_SUBDOMAIN_NOPS = (
    ("ws_subdomain_1", 0xF29CA0, 0xF29CF4, 0xF29CD8,
     "9c525a18a958f7b6c75d21d5ca8ef20c3b4e733c764a9032b5dece6fa940a5e0"),
    ("ws_subdomain_2", 0xF2A75C, 0xF2A7B0, 0xF2A794,
     "daa24f07aa0b56b0fa37b51a6405f060a37c9d6ac8a34b95081ea452fa7d210c"),
)

# ARM64 433304: (resource key, instruction VA, continuation VA, SHA-256).
# Cover the skipped block AND the first two instructions at its destination.
SETTINGS_SKIPS = (
    ("system_button_star", 0x1FE56B4, 0x1FE5908,
     "811266a1d99c4c02f5013acf1f806e676f1ece10d600b54bc43ba0a8bb6f006c"),
    ("system_button_social", 0x1FE5B78, 0x1FE5DBC,
     "df55f5c98d8bb7ac89e00b3fbfc15f3b171847201eac850953a8fb382138b71f"),
    ("system_button_starboard", 0x1FE4B24, 0x1FE4D68,
     "143f7ca4987fae07a107c79e05707a6328da67a6e6031969a587ee20328ecef1"),
    ("system_button_support", 0x1FE626C, 0x1FE6460,
     "d1f567ed6cb8bec33db4ab0e20a8e27f596ba3a395c4c47f3d0931a5a77f5335"),
)


# Branch over damage only; keep the normal impact continuation. In particular,
# do not disable the shared energy or wing loss functions globally.
HIT_SKIPS = (
    ("crab_energy", 0x15A2BD8, 0x15A2DA8,
     "9698178826e291533e02cc8fd636bf0501a6644c1a7f89be7c14d4f6e7e6af00"),
    ("crab_wings", 0x15A2E18, 0x15A2E80,
     "60742f477cc3e160d59f9b976ba36f12530ec4eb566f4eaf989203e2f3b0ad63"),
)

# X21 is the local avatar. Retain the original normalization of [X19+0x160]
# at 0x15e852c, then use the same force and LandRoll calls as 0x15a2ea0.
# No new stack frame: [SP+0x40,SP+0x50) is the old damage scratch buffer.
KRILL_ENTRY = 0x15E8468
KRILL_ROLL = 0x15E8560
KRILL_END = 0x15E8688
KRILL_CONTEXT = "dd6099c02685edd5f436b9eb10516fdaa9558bb990fe93ec0ab8aa71babe3ff4"
KRILL_WORDS = (
    0x52A86048, 0x4E040D01, 0x6E21DC00, 0x3D8013E0,  # [sp+64] = direction * 130
    0xF9400EA0, 0x910103E1,                          # physics = avatar+0x18, vector
    0x52847E08, 0x72A92E88, 0x1E270100, 0x97F21746,  # S0 = 1e6; BL 0x126e29c
    0xF94012A0, 0x910103E2, 0xA9007C5F,              # animator = avatar+0x20, clear params
    0x52800028, 0x39000848, 0x0F03F601, 0xFC004041,  # byte[2]=1; floats[4,8]=1
    0xB0FF7E21, 0x913D6421, 0x97F37590,              # X1 = LandRoll; BL 0x12c5bec
    0xF94012A0, 0x528000E1, 0x97F3786E, 0x14000033,  # mode 7; BL 0x12c6770; B KRILL_END
)

# run-3 BoostLift. Both short detours rejoin immediately after the displaced
# instruction, where NZCV is dead. s9 (lift) and s0 (thrust) hold glideP.
BOOST_START, BOOST_END = 0x233A340, 0x233A9A4
BOOST_CONTEXT = "68e4baa8eba059786d00a8fa888330a25dda1c6a1897e6032557bc45ab51e4b8"
BOOST_WORDS = {
    0x233A7E8: (0x52A84389, 0x14230985),  # mov w9, #39.0f; b 2bfce00
    0x233A988: (0x14230926,),             # b 2bfce20
    # fmov s3,w9; fcmp s9,#0; b.le +8; fmov s3,#3; b 233a7f0
    0x2BFCE00: (0x1E270123, 0x1E202128, 0x5400004D, 0x1E211003, 0x17DCF678),
    # fmov s4,#20; fcmp s0,#0; b.le +8; fmov s4,#30; b 233a98c
    0x2BFCE20: (0x1E269004, 0x1E202008, 0x5400004D, 0x1E27D004, 0x17DCF6D7),
}


def verify_library(data: bytes, redirects=DEFAULT_REDIRECTS) -> dict:
    segments = Segments(data)
    report = {"checks": [], "ok": True}
    for label, needle in [
        ("skynet", SKYNET_OLD), ("support", SUPPORT_OLD),
        ("otp_create", OTP_CREATE_OLD), ("otp_revoke", OTP_REVOKE_OLD),
        ("main_template", MAIN_TEMPLATE), ("ws_template", WS_TEMPLATE),
    ]:
        off = unique_string_offset(data, needle, label)
        report["checks"].append({"string": label, "offset": off, "va": segments.va_of(off)})
    for red in redirects:
        adrp, add = read_pair(data, segments, red.pc)
        target = pair_target(red.pc, adrp, add)
        expected_off = unique_string_offset(data, red.expected, f"target of {red.pc:#x}")
        if target != segments.va_of(expected_off):
            raise PatchError(
                f"{red.pc:#x}: points at {target:#x}, expected the {red.expected!r} string "
                f"at {segments.va_of(expected_off):#x}")
        report["checks"].append({"redirect": hex(red.pc), "target_va": target})
    for label, pc_start, pc_end, nop_pc, expected in WS_SUBDOMAIN_NOPS:
        start = segments.offset_of(pc_start)
        end = segments.offset_of(pc_end - 1) + 1
        if end - start != pc_end - pc_start or hashlib.sha256(data[start:end]).hexdigest() != expected:
            raise PatchError(f"{label}: unexpected WS host splice at {pc_start:#x} (expected ARM64 433304)")
        report["checks"].append({"ws_subdomain": label, "offset": segments.offset_of(nop_pc), "pc": nop_pc})
    for key, pc, target, expected in SETTINGS_SKIPS + HIT_SKIPS:
        start = segments.offset_of(pc)
        end = segments.offset_of(target + 7) + 1
        if end - start != target + 8 - pc or hashlib.sha256(data[start:end]).hexdigest() != expected:
            raise PatchError(f"{key}: unexpected native code at {pc:#x} (expected ARM64 433304)")
        kind = "settings_button" if key.startswith("system_button_") else "hit_skip"
        report["checks"].append({kind: key, "offset": start, "target_va": target})
    start = segments.offset_of(0x15E80E8)
    end = segments.offset_of(0x15E86C4) + 4
    if (hashlib.sha256(data[start:end]).hexdigest() != KRILL_CONTEXT or
            data[segments.offset_of(0x5ADF59):][:9] != b"LandRoll\0"):
        raise PatchError("unexpected DarkCreature hit path (expected ARM64 433304)")
    report["checks"].append({"krill_roll": KRILL_ROLL, "target_va": KRILL_END})
    start, end = segments.offset_of(BOOST_START), segments.offset_of(BOOST_END)
    if hashlib.sha256(data[start:end]).hexdigest() != BOOST_CONTEXT:
        raise PatchError("unexpected BoostLift ramp (expected ARM64 433304)")
    for pc, words in BOOST_WORDS.items():
        if not BOOST_START <= pc < BOOST_END:
            off = segments.offset_of(pc)
            if data[off:off + 4*len(words)] != bytes(4*len(words)):
                raise PatchError(f"unexpected boost padding at {pc:#x}")
    report["checks"].append({"boost_ramp": start})
    return report


def validate_origin(host: str) -> bytes:
    host_b = host.rstrip("/").encode()
    if not host_b.startswith((b"http://", b"https://")):
        raise PatchError("--host must start with http:// or https://")
    rest = host_b.split(b"://", 1)[1]
    if not rest or any(c in rest for c in b"/ \t\r\n@?#"):
        raise PatchError("--host must be a bare origin like https://sky.example.com (no path, userinfo, query or spaces)")
    return host_b


def patch_private_ui(data: bytes) -> tuple[bytes, list]:
    """Run-3 ARM64: use the game's normal skip handler, not a playhead write."""
    segments = Segments(data)
    library = bytearray(data)
    changes = []
    # Signatures start one instruction before the edit. Preserve loop exclusion
    # in both paths: ambient loops have no terminal cutscene state.
    edits = [
        # After TBNZ loop: mov w19,#1; b 0x2496b1c (existing bool epilogue).
        ("timeline_button", 0x2496ADC, "29020037 0090221e 01b048bd 2020201e",
         "33008052 0f000014"),
        # After TBNZ loop in the click handler: b 0x2493714 (normal onSkip).
        ("timeline_action", 0x24936F4, "4afe0737 29d16339 4a437439 29010a2a", "08000014"),
        # On version mismatch continue startup at 0xeadbbc. Skip both the
        # prompt and the "TOS Accepted" log, without writing a consent value.
        ("no_startup_tos", 0xEADB80, "bf02086b c1030054 21b0ff90 21f83191", "e1010054"),
    ]
    for label, pc, signature, new in edits:
        off = segments.offset_of(pc)
        if data[off - 4:off + 12] != bytes.fromhex(signature):
            raise PatchError(f"unexpected {label} sequence at {pc:#x} (expected ARM64 433304)")
        code = bytes.fromhex(new)
        library[off:off + len(code)] = code
        changes.append({"type": label, "pc": pc, "offset": off, "instruction": new})
    return bytes(library), changes


def patch_free_flight(data: bytes) -> tuple[bytes, dict]:
    """Skip only BoostLift's spend call, after eligibility and strength calculation."""
    pc = 0x233EEA0
    off = Segments(data).offset_of(pc)
    # mov w1, #StepMechanicsConsumeEnergy; bl 0x122bc64; mov w0, #1
    if data[off - 4:off + 8] != bytes.fromhex("81068052 71b3bb97 20008052"):
        raise PatchError(f"unexpected BoostLift spend sequence at {pc:#x} (expected ARM64 433304)")
    library = bytearray(data)
    struct.pack_into("<I", library, off, 0xD503201F)  # AArch64 NOP
    return bytes(library), {"type": "free_flight", "label": "BoostLift", "pc": pc,
                            "offset": off, "instruction": "0xd503201f"}


def patch_shop_url(data: bytes, shop_url: str) -> tuple[bytes, dict]:
    """Rewrite the hard-coded ThatSkyShop URL in place inside its 78-byte slot."""
    new = validate_origin(shop_url)
    library = bytearray(data)
    changes: list = []
    off = unique_string_offset(bytes(library), SHOP_URL_OLD, "shop_url")
    put_in_slot(library, off, len(SHOP_URL_OLD), new, "shop_url", changes)
    return bytes(library), {
        "source_sha256": hashlib.sha256(data).hexdigest(),
        "output_sha256": hashlib.sha256(bytes(library)).hexdigest(),
        "changes": changes,
    }


def build_patched_library(data: bytes, host: str, redirects=DEFAULT_REDIRECTS) -> tuple[bytes, dict]:
    """Rewrite the four official URLs and apply settings, collision and lift changes in place.

    Layout facts (real 0.35.6 library): the string pool is packed, so every
    string is followed directly by the next one -- there is NO spare room
    behind any string.  We therefore only ever write inside the slot the old
    string already owns (new string + NUL padding up to the old length).

    The account host itself ("https://%s", "https://%s/account/ws", the OAuth
    URLs) is NOT stored in this library: it is formatted from the Java
    BuildConfig.SKY_SERVER_HOSTNAME value (patch_dex_host.py).  Those template
    references are left untouched on purpose.
    """
    host_b = validate_origin(host)
    verify_library(data, redirects)   # layout + ADRP/ADD sanity, read-only

    library = bytearray(data)
    changes: list = []
    for label, old, new in [
        ("skynet", SKYNET_OLD, host_b + b"/"),
        ("support", SUPPORT_OLD, host_b + SUPPORT_PATH),
        ("otp_create", OTP_CREATE_OLD, host_b + b"/starwatch/auth/api/v1/otp/create"),
        ("otp_revoke", OTP_REVOKE_OLD, host_b + b"/starwatch/auth/api/v1/otp/revoke"),
    ]:
        off = unique_string_offset(bytes(library), old, label)
        put_in_slot(library, off, len(old), new, label, changes)

    # Forward branches to the verified original continuations.
    segments = Segments(data)
    for label, _start, _end, nop_pc, _ in WS_SUBDOMAIN_NOPS:
        off = segments.offset_of(nop_pc)
        struct.pack_into("<I", library, off, 0xD503201F)  # AArch64 NOP
        changes.append({"type": "ws_subdomain_nop", "label": label, "offset": off,
                        "pc": nop_pc, "instruction": "0xd503201f"})
    for key, pc, target, _ in SETTINGS_SKIPS + HIT_SKIPS:
        off = segments.offset_of(pc)
        branch = 0x14000000 | ((target - pc) // 4)  # AArch64 B imm26, relative to PC
        struct.pack_into("<I", library, off, branch)
        kind = "settings_skip" if key.startswith("system_button_") else "hit_skip"
        changes.append({"type": kind, "label": key, "offset": off,
                        "pc": pc, "target_va": target, "instruction": hex(branch)})

    struct.pack_into("<I", library, segments.offset_of(KRILL_ENTRY), 0x14000031)  # B 0x15e852c
    off = segments.offset_of(KRILL_ROLL)
    struct.pack_into(f"<{len(KRILL_WORDS)}I", library, off, *KRILL_WORDS)
    changes.append({"type": "knockdown", "label": "krill", "pc": KRILL_ENTRY,
                    "roll_va": KRILL_ROLL, "target_va": KRILL_END})
    for pc, words in BOOST_WORDS.items():
        struct.pack_into(f"<{len(words)}I", library, segments.offset_of(pc), *words)
    changes.append({"type": "boost", "hover": {"lift": 39, "thrust": 20},
                    "glide": {"lift": 3, "thrust": 30}})
    if len(library) != len(data):
        raise PatchError("internal error: library size changed")
    report = {
        "host": host,
        "source_sha256": hashlib.sha256(data).hexdigest(),
        "output_sha256": hashlib.sha256(bytes(library)).hexdigest(),
        "changes": changes,
        "note": "account host comes from BuildConfig.SKY_SERVER_HOSTNAME; run patch_dex_host.py too",
    }
    return bytes(library), report


def patch_apk_copy(src: Path, dst: Path, library: bytes) -> dict:
    """Copy an APK and replace the .so entry in place (same size/layout)."""
    if src.resolve() == dst.resolve():
        raise PatchError("output must differ from source")
    with zipfile.ZipFile(src) as archive:
        try:
            info = archive.getinfo(LIB_ENTRY)
        except KeyError:
            raise PatchError(f"{LIB_ENTRY} not found in APK")
        if info.compress_type != zipfile.ZIP_STORED:
            raise PatchError(f"{LIB_ENTRY} must be STORED (uncompressed) in the APK")
        if info.file_size != len(library):
            raise PatchError("patched library size differs from the APK entry (internal error)")

    with open(src, "rb") as fin, open(dst, "wb") as fout:
        shutil.copyfileobj(fin, fout, length=8 * 1024 * 1024)

    crc = zlib.crc32(library) & 0xFFFFFFFF
    with open(dst, "r+b") as f:
        # Local header: signature(4) version(2) flags(2) method(2) time(2)
        # date(2) crc(4) -> CRC at +14; name/extra lengths at +26.
        f.seek(info.header_offset)
        header = f.read(30)
        if header[:4] != b"PK\x03\x04":
            raise PatchError("local file header not found for library entry")
        name_len, extra_len = struct.unpack_from("<HH", header, 26)
        content_off = info.header_offset + 30 + name_len + extra_len
        f.seek(content_off)
        f.write(library)
        f.seek(info.header_offset + 14)
        f.write(struct.pack("<I", crc))
        # Central directory: find our entry and fix its CRC (at +16).
        f.seek(0, 2)
        size = f.tell()
        f.seek(max(0, size - 65557))
        tail = f.read()
        eocd = tail.rfind(b"PK\x05\x06")
        if eocd < 0:
            raise PatchError("end of central directory not found")
        # EOCD layout: ... total entries at +10, CD size at +12, CD offset at +16.
        cd_offset = struct.unpack_from("<I", tail, eocd + 16)[0]
        cd_count = struct.unpack_from("<H", tail, eocd + 10)[0]
        if cd_offset == 0xFFFFFFFF or cd_count == 0xFFFF:
            raise PatchError("ZIP64 central directory is not supported by this tool")
        pos = cd_offset
        for _ in range(cd_count):
            f.seek(pos)
            rec = f.read(46)
            if rec[:4] != b"PK\x01\x02":
                raise PatchError("invalid central directory while patching APK copy")
            nlen, elen, clen = struct.unpack_from("<HHH", rec, 28)
            name = f.read(nlen)
            if name == LIB_ENTRY.encode():
                f.seek(pos + 16)
                f.write(struct.pack("<I", crc))
                break
            pos += 46 + nlen + elen + clen
        else:
            raise PatchError("library entry missing from central directory")

    with zipfile.ZipFile(dst) as archive:
        bad = archive.testzip()
        if bad is not None:
            raise PatchError(f"output APK failed CRC check at {bad}")
        if archive.read(LIB_ENTRY) != library:
            raise PatchError("output APK library entry does not match patched bytes")
    return {"library_data_offset": content_off, "crc32": hex(crc)}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--verify-so", help="check a libBootloader.so file")
    group.add_argument("--so", help="patch an extracted libBootloader.so")
    group.add_argument("--apk", help="patch the library entry inside an APK copy")
    parser.add_argument("--so-out", help="patched .so output path")
    parser.add_argument("--apk-out", help="patched APK output path")
    parser.add_argument("--host", help="public origin, e.g. https://sky.example.com")
    parser.add_argument("--shop-url", help="with --so: replace the ThatSkyShop URL with this bare origin")
    parser.add_argument("--private-ui", action="store_true", help="with --so: timeline skip and no startup ToS")
    parser.add_argument("--free-flight", action="store_true", help="with --so: skip BoostLift energy spend")
    parser.add_argument("--audit", help="write the JSON report to this path too")
    args = parser.parse_args(argv)
    if args.private_ui and not args.so:
        parser.error("--private-ui requires --so")
    if args.free_flight and not args.so:
        parser.error("--free-flight is only supported with --so")
    if args.shop_url and not args.so:
        parser.error("--shop-url is only supported with --so")
    try:
        if args.verify_so:
            report = verify_library(Path(args.verify_so).read_bytes())
            report["mode"] = "verify-so"
            report["source_sha256"] = hashlib.sha256(Path(args.verify_so).read_bytes()).hexdigest()
        elif args.so:
            if not args.so_out or not (args.host or args.shop_url or args.free_flight or args.private_ui):
                parser.error("--so needs --so-out and at least one of --host / --shop-url / --free-flight / --private-ui")
            data = Path(args.so).read_bytes()
            report = {"source_sha256": hashlib.sha256(data).hexdigest(), "changes": []}
            if args.host:
                data, patched = build_patched_library(data, args.host)
                report["host"] = args.host
                report["changes"] += patched["changes"]
                report["note"] = patched["note"]
            if args.private_ui:
                data, changes = patch_private_ui(data)
                report["changes"] += changes
            if args.free_flight:
                data, change = patch_free_flight(data)
                report["changes"].append(change)
            if args.shop_url:
                data, shop_report = patch_shop_url(data, args.shop_url)
                report["shop_url"] = args.shop_url
                report["changes"] += shop_report["changes"]
            report["output_sha256"] = hashlib.sha256(data).hexdigest()
            Path(args.so_out).write_bytes(data)
        elif args.apk:
            if not args.apk_out or not args.host:
                parser.error("--apk needs --apk-out and --host")
            src = Path(args.apk)
            with zipfile.ZipFile(src) as archive:
                original = archive.read(LIB_ENTRY)
            patched, report = build_patched_library(original, args.host)
            report["apk"] = patch_apk_copy(src, Path(args.apk_out), patched)
    except (PatchError, zipfile.BadZipFile, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    text = json.dumps(report, indent=2)
    if args.audit:
        Path(args.audit).write_text(text + "\n", encoding="utf-8")
    print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
