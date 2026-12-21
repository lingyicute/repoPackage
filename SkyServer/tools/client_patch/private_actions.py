#!/usr/bin/env python3
"""ARM64 run-3 only. Apply after --private-ui and before host redirection."""
import argparse
import hashlib
from pathlib import Path
import re
import struct
import zipfile

try:
    from keystone import Ks, KS_ARCH_ARM64, KS_MODE_LITTLE_ENDIAN
except ImportError as exc:
    raise ValueError('Install keystone-engine==0.9.2 for private actions') from exc
from patch_bootloader import Segments
from teleport_picker import catalog

# Verify the dispatch table reader, all repurposed instructions and both exits.
DRESS_PC = 0x2bfcd00  # zero padding after RET at 2bfcc04, before 2bfd000
DRESS_SIZE = 0x100
BLOCKS = [
    (DRESS_PC, DRESS_PC + DRESS_SIZE, hashlib.sha256(bytes(DRESS_SIZE)).hexdigest()),
    (0x1bf88a0, 0x1bf89bc, 'c18aeac72e25d68224281ea842fbced8ca2b3af82fdb3ac5d0aeed4e71d3c441'),
    (0x19f5514, 0x19f5530, '44ffe5502e1b17434df3a017614d36ba64ffaa4cfa26b437ebc347b180947719'),
    (0xe35598, 0xe355d8, 'b8b88cb3b0268a62059b8cf5a1d895346a15372c7c60f9b3a88e2ccc4df53e64'),
    (0xe35cd0, 0xe36044, 'c2ab1487b3676349f5acb7b3c87001de9bafc4b2ed87f3e2e2caee8c4de8fe9f'),
    (0xe38348, 0xe38450, 'a6b04a813afabe4aca9e8145f6d14b415e052d8a01b300c36ad16217d57db472'),
    (0x14cb3b8, 0x14cb4b4, '8c8edc97ce418783a83c7e30063e591812825d2b69697ca9685b827dc5299041'),
]


def level_id(name):
    value = 0x811c9dc5
    for b in name.encode('ascii'):
        value = ((value ^ b) * 0x1000193) & 0xffffffff
    return value


# At 14cb3c8: x19 = chat manager, x20 = event context, x22 + e8 = local
# queue text. No extra frame. x21 is scratch in the replaced send path.
# Only the original BL is displaced. Never pass a received message here.
CHAT = '''
    add x9, x22, #0xe8
    ldr w10, [x9]
    mov w11, #0x742f
    movk w11, #0x70, lsl #16
    cmp w10, w11
    b.eq discard
    movk w11, #0x2070, lsl #16
    cmp w10, w11
    b.ne normal
    add x9, x9, #4
    mov w10, #0x9dc5
    movk w10, #0x811c, lsl #16
    mov w11, #0x193
    movk w11, #0x100, lsl #16
    mov w12, #0
map_loop:
    ldrb w13, [x9], #1
    cmp w13, #32
    b.eq map_done
    cbz w13, discard
    eor w10, w10, w13
    mul w10, w10, w11
    add w12, w12, #1
    cmp w12, #64
    b.lo map_loop
    b discard
map_done:
    adr x11, maps
    mov w14, #{count}
lookup:
    ldr w13, [x11], #4
    cmp w13, w10
    b.eq found
    subs w14, w14, #1
    b.ne lookup
    b discard
found:
    mov x21, x9
    ldrb w10, [x9]
    cbz w10, discard
    mov w11, #65
point_loop:
    ldrb w10, [x9], #1
    cbz w10, ready
    cmp w10, #95
    b.eq next_char
    sub w13, w10, #48
    cmp w13, #9
    b.ls next_char
    orr w10, w10, #32
    sub w10, w10, #97
    cmp w10, #25
    b.hi discard
next_char:
    subs w11, w11, #1
    b.ne point_loop
    b discard
ready:
    ldr x8, [x19, #0x18]
    ldr x8, [x8, #0x528]
    cbz x8, discard
    bl #0x14aacf0
    mov x1, x0
    mov x0, x20
    mov w2, wzr
    mov w3, #-1
    bl #0x1752e30
    cbz x0, discard
    mov x20, x0
    add x0, x20, #0x40
    add x1, x22, #0xec
    sub x2, x21, x1
    sub x2, x2, #1
    bl #0xe0e108
    add x0, x20, #0x58
    adr x1, white
    bl #0xe234d4
    ldr x8, [x19, #0x18]
    ldr x8, [x8, #0x528]
    mov w9, #0x6280
    add x0, x8, x9
    ldrh w10, [x21]
    cmp w10, #48
    cinc x1, x21, eq
    bl #0xe234d4
    mov w8, #0x3f800000
    mov w9, #0x40000000
    str w8, [x20, #0x70]
    str w9, [x20, #0x78]
    mov x0, x20
    mov w1, #1
    bl #0x1752e04
    b #0x14cb494
discard:
    b #0x14cb49c
normal:
    b #{dress}
white:
    .word 0x74696857, 0x65
maps:
    nop
'''


# Non-/tp local submissions. The normal path must leave x0 unchanged.
# Use only the fields read by OutfitSelect::configure; no world object or
# region is registered. x21 survives both calls; SP remains 16-byte aligned.
DRESS = """
    mov w11, #0x642f
    movk w11, #0x72, lsl #16
    cmp w10, w11
    b.eq reject
    movk w11, #0x2072, lsl #16
    cmp w10, w11
    b.ne chat
    ldrh w12, [x9, #4]
    sub w12, w12, #48
    cmp w12, #3
    b.ls allowed
    cmp w12, #8
    b.ne reject
allowed:
    ldr x8, [x19, #0x18]
    cbz x8, reject
    ldr x8, [x8, #0x740]
    cbz x8, reject
    ldr x21, [x8, #0x48]
    cbz x21, reject
    ldr x8, [x21, #0x10]
    cbz x8, reject
    ldrb w9, [x21, #0x18]
    cmp w9, #0x3b
    b.hs reject
    ldrb w10, [x8, #0x469]
    cmp w10, #255
    b.ne reject
    ldrb w10, [x8, #0x269]
    cmp w10, w9
    b.eq reject
    add x8, x8, #0x270
    ldr x8, [x8, w9, uxtw #3]
    cmp x8, x21
    b.ne reject
    sub sp, sp, #0x90
    stp xzr, xzr, [sp, #0x28]
    str xzr, [sp, #0x38]
    mov w8, #0x100
    str w8, [sp, #0x50]
    str w12, [sp, #0x54]
    strb wzr, [sp, #0x80]
    mov x0, sp
    mov x1, x21
    bl #0x1bf88a0
    add sp, sp, #0x90
    mov x0, x21
    bl #0x19f5514
reject:
    b #0x14cb49c
chat:
    bl #0xf2f070
    b #0x14cb3cc
"""


def assemble_chat(asm, pc, names):
    ids = sorted(map(level_id, names))
    count = len(ids)
    if not count:
        raise ValueError('empty map catalog')
    if len(set(ids)) != count:
        raise ValueError('duplicate map ID')
    # Replace the placeholder nop at maps with the exact table scanned by lookup.
    code = bytes(asm.asm(CHAT.format(count=count, dress=hex(DRESS_PC)), addr=pc)[0])
    return code[:-4] + struct.pack(f'<{count}I', *ids)


def patch(data, names, *, radio=False):
    offset = Segments(data).offset_of
    for start, end, digest in BLOCKS:
        if hashlib.sha256(data[offset(start):offset(end)]).hexdigest() != digest:
            raise ValueError(f'unexpected run-3 code at {start:#x}')
    if struct.unpack_from('<i', data, offset(0x5c5c38) + 14 * 4)[0] != 0xe35cd0 - 0xe355bc:
        raise ValueError('unexpected NewToSky dispatch')
    out = bytearray(data)
    asm = Ks(KS_ARCH_ARM64, KS_MODE_LITTLE_ENDIAN)

    def write(pc, code, n=4):
        buf = bytes(asm.asm(code, addr=pc)[0])
        if len(buf) != n:
            raise ValueError(f'wrong instruction count at {pc:#x}')
        out[offset(pc):offset(pc) + n] = buf

    # State 14: bypass widget creation, keep the original platform query,
    # ShowMOTD, preference 17 and state 15 writes. No widget cleanup needed.
    write(0xe35cd0, 'b #0xe38348')
    write(0xe38348, 'cbz x19, #0xe38954')
    write(0xe38360, 'b #0xe383dc')
    write(0xe3844c, 'b #0xe38954')
    # Reuse the now unreachable NewToSky builder; no ELF size changes.
    pc = 0xe35cd4
    body = assemble_chat(asm, pc, names)
    if pc + len(body) > 0xe36044:
        raise ValueError('chat code exceeds NewToSky block')
    out[offset(pc):offset(pc)+len(body)] = body
    dress = bytes(asm.asm(DRESS, addr=DRESS_PC)[0])
    if len(dress) > DRESS_SIZE:
        raise ValueError('wardrobe exceeds padding')
    out[offset(DRESS_PC):offset(DRESS_PC)+len(dress)] = dress
    write(0x14cb3c8, f'b #{pc:#x}')
    if radio:
        import radio_mixer
        radio_mixer.install(out, asm, pc + len(body))
    return bytes(out)


def apk_levels(apk):
    with zipfile.ZipFile(apk) as z:
        levels = {p.split('/')[3] for p in z.namelist()
                  if re.fullmatch(r'assets/Data/Levels/\w+/Objects\.level\.bin', p)}
    # Not every level asset is a valid teleport destination.
    destinations = set(catalog())
    missing = destinations - levels
    if missing:
        raise ValueError('APK missing maps: ' + ', '.join(sorted(missing)))
    return destinations


def verify_output(apk, expected, entry):
    with zipfile.ZipFile(apk) as archive:
        if archive.namelist().count(entry) != 1:
            raise ValueError('expected exactly one ARM64 library')
        actual = archive.read(entry)
    offset = Segments(expected).offset_of
    for start, end, _ in BLOCKS:
        region = slice(offset(start), offset(end))
        if actual[region] != expected[region]:
            raise ValueError(f'private actions changed during packaging at {start:#x}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('apk', type=Path)
    parser.add_argument('library', type=Path)
    args = parser.parse_args()
    levels = apk_levels(args.apk)
    patched = patch(args.library.read_bytes(), levels)
    args.library.write_bytes(patched)
    print('Applied returning-player path and /tp:', len(levels), 'maps')
