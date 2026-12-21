"""run-3: multiply only the Music VCA's computed gain, never its preference."""
import hashlib
import struct

from patch_bootloader import Segments

START, END = 0xdf5944, 0xdf5b58
CALL = 0xdf5b50
CAVE = 0xe36014  # last 48 bytes of skipped NewToSky builder, after /tp map ids
DUCK = 0x384aa50  # first new float after the last RW PT_LOAD's original BSS
DIGEST = '94005f4ee6d8b33310eecedf67a0ebf87b34e92d1c0cedcfb963a6368ce27698'

# x20 is the inline name without 'vca:/'. 'Musi' is unique in run-3's
# MasterBankGold.strings.bank. Caller-saved temporaries only. Tail-call PLT
# with the original LR so the game's FMOD error handling is unchanged.
MIX = f'''
    ldr w9, [x20]
    mov w10, #0x754d
    movk w10, #0x6973, lsl #16
    cmp w9, w10
    b.ne original
    adrp x9, #{DUCK & ~4095:#x}
    ldr s1, [x9, #{DUCK % 4096}]
    fmov s2, #1.0
    fsub s1, s2, s1
    fmul s0, s0, s1
original:
    b #0x2ce2500
'''


def install(out, asm, chat_end):
    offset = Segments(out).offset_of
    if hashlib.sha256(out[offset(START):offset(END)]).hexdigest() != DIGEST:
        raise ValueError('unexpected run-3 FMOD mixer')
    phoff = struct.unpack_from('<Q', out, 32)[0]
    stride, count = struct.unpack_from('<HH', out, 54)
    loads = [p for p in range(phoff, phoff + stride * count, stride)
             if struct.unpack_from('<I', out, p)[0] == 1]
    last = loads[-1]
    _, flags, _, va, _, filesz, memsz, _ = struct.unpack_from('<IIQQQQQQ', out, last)
    if flags != 6 or filesz >= memsz or va + memsz != DUCK:
        raise ValueError('unexpected run-3 BSS')
    # Android zero-initializes the extension: no broadcast = unity gain.
    struct.pack_into('<Q', out, last + 40, memsz + 4)
    code = bytes(asm.asm(MIX, addr=CAVE)[0])
    if chat_end > CAVE or CAVE + len(code) > 0xe36044:
        raise ValueError('radio mixer overlaps private actions')
    out[offset(CAVE):offset(CAVE) + len(code)] = code
    out[offset(CALL):offset(CALL) + 4] = bytes(asm.asm(f'bl #{CAVE:#x}', addr=CALL)[0])
