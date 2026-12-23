#!/usr/bin/env python3
"""Speed up Sky 0.35.6 (433304) login resource sync in libBootloader.so.

Removes two client-side serialization bottlenecks during login:
1. NewToSky state 0x1a (0xe36a08): instead of syncing 1 resource at a time and
   waiting 1+ extra frame after each completion, drain all completed resources
   at the front in one frame and prefetch a window of up to 8 pending resources.
2. AccountServerClient::Update (0xf29d48): after completing/advancing a slot,
   loop immediately back to 0xf29da4 in the same frame to submit the next
   queued request to HttpClient instead of stalling until the next frame.
"""
import hashlib
import struct

from elftools.elf.elffile import ELFFile


class FastLoginError(Exception):
    pass


# Verified SHA-256 anchors on Sky 0.35.6 (build 433304) ARM64 libBootloader.so.
NEWTOSKY_SYNC_START = 0xE36A08
NEWTOSKY_SYNC_END = 0xE36A84
NEWTOSKY_SYNC_SHA256 = "86835fe6ee535ff118ac1279a005780116dda698e007ff8e2ff67e78d0733b1b"

NEWTOSKY_HELPER_START = 0xE38738
NEWTOSKY_HELPER_END = 0xE38800
NEWTOSKY_HELPER_SHA256 = "428479a31eeb43bc1a2cd6371e640e107af5bf294f5aae573e01555d9d211696"

ACCT_UPDATE_START = 0xF29DA4
ACCT_UPDATE_END = 0xF2A1F0
ACCT_UPDATE_SHA256 = "32d7fc90f2e1528f4fb87a8d48dba5bc8625e935e2ecb50532357aebe5d90bdc"

CAVE_START = 0x2BFCE40
CAVE_END = 0x2BFD000
CAVE_SHA256 = "5c55c8f4db4010ba9203d83536d0609856af8c847ac039e37e7dde8fbd574b61"

# Target addresses in libBootloader.so
FN_IS_VALID = 0xF14178
FN_RES_SYNC = 0xF14C8C
FN_FREE_STR = 0xE26290
NEWTOSKY_UI_UPDATE = 0xE387B4
NEWTOSKY_DONE = 0xE387EC
ACCT_LOOP_HEAD = 0xF29DA4
ACCT_RETRY_EXIT = 0xF2A1E4

CAVE_ACCT = 0x2BFCE40
CAVE_SYNC = 0x2BFCE60


def _segments(data: bytes) -> list[tuple[int, int, int]]:
    if len(data) < 64 or data[:4] != b"\x7fELF" or data[4] != 2 or data[5] != 1:
        raise FastLoginError("not a little-endian ELF64 file")
    (e_phoff,) = struct.unpack_from("<Q", data, 32)
    e_phentsize, e_phnum = struct.unpack_from("<HH", data, 54)
    loads = []
    for i in range(e_phnum):
        off = e_phoff + i * e_phentsize
        p_type, _flags, p_offset, p_vaddr, _p_paddr, p_filesz, *_ = struct.unpack_from("<IIQQQQQQ", data, off)
        if p_type == 1 and p_filesz:
            loads.append((p_offset, p_vaddr, p_filesz))
    return loads


def _off(loads: list[tuple[int, int, int]], va: int) -> int:
    for p_offset, p_vaddr, p_filesz in loads:
        if p_vaddr <= va < p_vaddr + p_filesz:
            return p_offset + (va - p_vaddr)
    raise FastLoginError(f"VA {va:#x} not in PT_LOAD")


def _b(pc: int, target: int) -> int:
    diff = target - pc
    if diff % 4 or not -(1 << 27) <= diff < (1 << 27):
        raise FastLoginError(f"B out of range: {pc:#x} -> {target:#x}")
    return 0x14000000 | ((diff >> 2) & 0x03FFFFFF)


def _bl(pc: int, target: int) -> int:
    diff = target - pc
    if diff % 4 or not -(1 << 27) <= diff < (1 << 27):
        raise FastLoginError(f"BL out of range: {pc:#x} -> {target:#x}")
    return 0x94000000 | ((diff >> 2) & 0x03FFFFFF)


def _b_cond(pc: int, target: int, cond: int) -> int:
    diff = target - pc
    if diff % 4 or not -(1 << 20) <= diff < (1 << 20):
        raise FastLoginError(f"B.cond out of range: {pc:#x} -> {target:#x}")
    return 0x54000000 | (((diff >> 2) & 0x7FFFF) << 5) | (cond & 0xF)


def _cbnz(pc: int, target: int, rt: int) -> int:
    diff = target - pc
    if diff % 4 or not -(1 << 20) <= diff < (1 << 20):
        raise FastLoginError(f"CBNZ out of range: {pc:#x} -> {target:#x}")
    return 0x35000000 | (((diff >> 2) & 0x7FFFF) << 5) | (rt & 31)


def _tbnz(pc: int, target: int, rt: int, bit: int) -> int:
    diff = target - pc
    if diff % 4 or not -(1 << 15) <= diff < (1 << 15):
        raise FastLoginError(f"TBNZ out of range: {pc:#x} -> {target:#x}")
    b5 = (bit >> 5) & 1
    b40 = bit & 0x1F
    return 0x37000000 | (b5 << 31) | (b40 << 19) | (((diff >> 2) & 0x3FFF) << 5) | (rt & 31)


def _res_lookup_words(idx_reg: int, dst_reg: int) -> list[int]:
    """Emit res_ptr(x20, w<idx_reg>) into x<dst_reg> (clobbers x8..x12)."""
    # ldr w9, [x20, #0x1510]
    # mov w11, #0x1514
    # add x10, x20, w<idx>, uxtw
    # mov w12, #0x14d7
    # subs w8, w<idx>, w9
    # add x9, x20, x11
    # add x10, x10, x12
    # add x8, x9, w8, sxtw   (matches 0xe36a34: add x8, x9, x8 since w8 >= 0 when used)
    # csel x8, x10, x8, lo   (cond=3 = CC/LO)
    # ldrb w8, [x8]
    # add x8, x20, x8, lsl #3
    # ldr x<dst>, [x8, #0x12b0]
    return [
        0xB9551289,                          # ldr w9, [x20, #0x1510]
        0x5282A28B,                          # mov w11, #0x1514
        0x8B20428A | ((idx_reg & 31) << 16), # add x10, x20, w<idx>, uxtw
        0x52829AEC,                          # mov w12, #0x14d7
        0x6B090008 | ((idx_reg & 31) << 5),  # subs w8, w<idx>, w9
        0x8B0B0289,                          # add x9, x20, x11
        0x8B0C014A,                          # add x10, x10, x12
        0x8B080128,                          # add x8, x9, x8
        0x9A883148,                          # csel x8, x10, x8, lo
        0x39400108,                          # ldrb w8, [x8]
        0x8B080E88,                          # add x8, x20, x8, lsl #3
        0xF9495900 | (dst_reg & 31),         # ldr x<dst>, [x8, #0x12b0]
    ]


def verify(data: bytes) -> None:
    loads = _segments(data)
    checks = (
        ("newtosky_sync", NEWTOSKY_SYNC_START, NEWTOSKY_SYNC_END, NEWTOSKY_SYNC_SHA256),
        ("newtosky_helper", NEWTOSKY_HELPER_START, NEWTOSKY_HELPER_END, NEWTOSKY_HELPER_SHA256),
        ("acct_update_loop", ACCT_UPDATE_START, ACCT_UPDATE_END, ACCT_UPDATE_SHA256),
        ("cave_fast_login", CAVE_START, CAVE_END, CAVE_SHA256),
    )
    for label, start, end, expected in checks:
        o1, o2 = _off(loads, start), _off(loads, end - 1) + 1
        if o2 - o1 != end - start or hashlib.sha256(data[o1:o2]).hexdigest() != expected:
            raise FastLoginError(f"{label}: unexpected code at {start:#x}..{end:#x} (expected ARM64 433304)")


def _build_acct_cave(base: int) -> list[int]:
    # 0x2bfce40:
    #   mov x0, sp
    #   bl FN_FREE_STR
    #   ldrb w8, [x20, #0xc]
    #   cmp w8, #2
    #   b.eq +8
    #   b ACCT_LOOP_HEAD
    #   b ACCT_RETRY_EXIT
    return [
        0x910003E0,                            # mov x0, sp
        _bl(base + 4, FN_FREE_STR),            # bl 0xe26290
        0x39403288,                            # ldrb w8, [x20, #0xc]
        0x7100091F,                            # cmp w8, #2
        _b_cond(base + 16, base + 24, 0),      # b.eq base+24
        _b(base + 20, ACCT_LOOP_HEAD),         # b 0xf29da4
        _b(base + 24, ACCT_RETRY_EXIT),        # b 0xf2a1e4
    ]


def _build_sync_cave(base: int) -> list[int]:
    insns: list[int] = []
    pos = lambda: base + len(insns) * 4

    # Prologue: save x21..x24
    insns.append(0xA9BE5BF5)  # stp x21, x22, [sp, #-0x20]!
    insns.append(0xA90163F7)  # stp x23, x24, [sp, #0x10]

    loop_adv = pos()
    insns.append(0xB94A2288)  # ldr w8, [x20, #0xa20]
    insns.append(0xB9555289)  # ldr w9, [x20, #0x1550]
    insns.append(0x6B09011F)  # cmp w8, w9
    b_exit_done_idx = len(insns)
    insns.append(0)           # placeholder: b.hs exit_done

    insns.extend(_res_lookup_words(8, 26))  # x26 = res_at(x20, w8)
    insns.append(0xAA1A03E0)  # mov x0, x26
    insns.append(_bl(pos(), FN_IS_VALID))
    tbnz_adv_idx = len(insns)
    insns.append(0)           # placeholder: tbnz w0, #0, adv_one
    insns.append(0x39403348)  # ldrb w8, [x26, #0xc]
    insns.append(0x7100211F)  # cmp w8, #8
    b_prefetch_idx = len(insns)
    insns.append(0)           # placeholder: b.ne start_prefetch

    adv_one = pos()
    insns.append(0xB94A2288)  # ldr w8, [x20, #0xa20]
    insns.append(0x11000508)  # add w8, w8, #1
    insns.append(0xB90A2288)  # str w8, [x20, #0xa20]
    insns.append(_b(pos(), loop_adv))

    start_prefetch = pos()
    insns.append(0xB94A2295)  # ldr w21, [x20, #0xa20]
    insns.append(0xB9555289)  # ldr w9, [x20, #0x1550]
    insns.append(0x110022B6)  # add w22, w21, #8
    insns.append(0x6B0902DF)  # cmp w22, w9
    insns.append(0x1A968136)  # csel w22, w9, w22, hi (cond=8 = HI)

    loop_prefetch = pos()
    insns.append(0x6B1602BF)  # cmp w21, w22
    b_exit_ui_idx = len(insns)
    insns.append(0)           # placeholder: b.hs exit_ui
    insns.extend(_res_lookup_words(21, 23))  # x23 = res_at(x20, w21)
    insns.append(0xAA1703E0)  # mov x0, x23
    insns.append(_bl(pos(), FN_IS_VALID))
    tbnz_next_idx = len(insns)
    insns.append(0)           # placeholder: tbnz w0, #0, next_prefetch
    insns.append(0x394032E8)  # ldrb w8, [x23, #0xc]
    cbnz_next_idx = len(insns)
    insns.append(0)           # placeholder: cbnz w8, next_prefetch
    insns.append(0xAA1703E0)  # mov x0, x23
    insns.append(_bl(pos(), FN_RES_SYNC))

    next_prefetch = pos()
    insns.append(0x110006B5)  # add w21, w21, #1
    insns.append(_b(pos(), loop_prefetch))

    exit_ui = pos()
    insns.append(0xA94163F7)  # ldp x23, x24, [sp, #0x10]
    insns.append(0xA8C25BF5)  # ldp x21, x22, [sp], #0x20
    insns.append(_b(pos(), NEWTOSKY_UI_UPDATE))

    exit_done = pos()
    insns.append(0xA94163F7)  # ldp x23, x24, [sp, #0x10]
    insns.append(0xA8C25BF5)  # ldp x21, x22, [sp], #0x20
    insns.append(_b(pos(), NEWTOSKY_DONE))

    # Patch forward branches
    insns[b_exit_done_idx] = _b_cond(base + b_exit_done_idx * 4, exit_done, 2)  # CS/HS
    insns[tbnz_adv_idx] = _tbnz(base + tbnz_adv_idx * 4, adv_one, 0, 0)
    insns[b_prefetch_idx] = _b_cond(base + b_prefetch_idx * 4, start_prefetch, 1)  # NE
    insns[b_exit_ui_idx] = _b_cond(base + b_exit_ui_idx * 4, exit_ui, 2)  # CS/HS
    insns[tbnz_next_idx] = _tbnz(base + tbnz_next_idx * 4, next_prefetch, 0, 0)
    insns[cbnz_next_idx] = _cbnz(base + cbnz_next_idx * 4, next_prefetch, 8)
    return insns


def patch(data: bytes) -> tuple[bytes, dict]:
    verify(data)
    loads = _segments(data)
    lib = bytearray(data)

    acct_words = _build_acct_cave(CAVE_ACCT)
    sync_words = _build_sync_cave(CAVE_SYNC)
    if CAVE_ACCT + len(acct_words) * 4 > CAVE_SYNC:
        raise FastLoginError("account cave overlaps sync cave")
    if CAVE_SYNC + len(sync_words) * 4 > CAVE_END:
        raise FastLoginError("sync cave overflows available padding")

    edits = [
        (CAVE_ACCT, acct_words),
        (CAVE_SYNC, sync_words),
        (NEWTOSKY_SYNC_START, [_b(NEWTOSKY_SYNC_START, CAVE_SYNC)]),
        (0xF29EF4, [_b(0xF29EF4, ACCT_LOOP_HEAD)]),
        (0xF29F6C, [_b(0xF29F6C, ACCT_LOOP_HEAD)]),
        (0xF29F8C, [_b(0xF29F8C, ACCT_LOOP_HEAD)]),
        (0xF2A1DC, [_b(0xF2A1DC, CAVE_ACCT)]),
    ]
    for va, words in edits:
        off = _off(loads, va)
        struct.pack_into(f"<{len(words)}I", lib, off, *words)

    return bytes(lib), {
        "newtosky_sync_hook": hex(NEWTOSKY_SYNC_START),
        "sync_cave_end": hex(CAVE_SYNC + len(sync_words) * 4),
        "acct_cave": hex(CAVE_ACCT),
    }
