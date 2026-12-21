"""Link a freestanding room adapter into run-3's now unused ENet service code."""
import hashlib
import os
from pathlib import Path
import shlex
import struct
import subprocess
import tempfile

from patch_bootloader import Segments

BASE, LIMIT = 0x2b14a14, 0x2b15a14
AVATAR_LOAD = 0x11f4b88
CHECKS = [
    (0x11f4a60, 0x11f4bf4, 'd5a14106c6f3f50ad7b55229bd977d3fef59f8b2c84ffa184f38d3cad450200a'),
    (0x1ae7568, 0x1ae76f8, '607c077269fb47ae5815a558fbe307df24cefcdb9a7b26459159fbb14ff4fc12'),
    (0x1abe950, 0x1abf8dc, '000abba1289fe290b078a0a1813bd0631cc9cc8e0cc96b05009fb63476ca6f18'),
    # Unpatched statistics callback reads our host/peer ABI directly.
    (0x1add2dc, 0x1add370, 'f89ff40723aac58d47dd962bacb6d9cf6e7166b87b0cbc6bc8cfdf0753dc4379'),
    (0x2b11200, 0x2b17210, '883316504db40219c939efb96afac278d445219d4a9898437f8706e7604f0008'),
    (0x2ce0310, 0x2ce1140, '6c27e8f6a5a2867a3f16355a156484a630b1fe049304abbe0708403159457648'),
]
# Call sites, not global libc hooks. The old flush uses a tail branch.
CALLS = {
    0x1abe9c0: 'room_create', 0x1abe9f8: 'room_connect',
    0x1abea10: None, 0x1abea24: None,  # ENet ping and timeout settings
    0x1abeec0: 'room_disconnect', 0x1abeed8: 'room_disconnect',
    0x1abef0c: 'room_destroy', 0x1abefec: 'room_disconnect',
    0x1abeff8: 'room_destroy', 0x1abf038: 'room_flush',
    0x1abf2a8: 'room_send', 0x1abf348: 'room_service', 0x1abf804: 'room_destroy',
}


def branch(pc, dest, link):
    diff = dest - pc
    if diff % 4 or not -(1 << 27) <= diff < (1 << 27):
        raise ValueError('invalid room branch')
    return (0x94000000 if link else 0x14000000) | ((diff // 4) & 0x3ffffff)


def link_object(obj, lib):
    text = obj.get_section_by_name('.text')
    if obj['e_machine'] != 'EM_AARCH64' or not text or not 0 < text.data_size <= LIMIT - BASE:
        raise ValueError('unexpected room adapter object or code size')
    if any(s['sh_flags'] & 2 and s.data_size and s.name != '.text' for s in obj.iter_sections()):
        raise ValueError('room adapter must use .text only')
    code = bytearray(text.data())
    symbols = obj.get_section_by_name('.symtab')
    addresses = {s.name: BASE + s['st_value'] for s in symbols.iter_symbols()
                 if s['st_shndx'] == obj.get_section_index('.text') and s.name}
    if any(not BASE <= addresses.get(name, 0) < BASE + len(code) for name in CALLS.values() if name):
        raise ValueError('missing room entry point')
    addresses.update(packet_create=0x2b12024, packet_destroy=0x2b11fb8)
    dyn = lib.get_section_by_name('.dynsym')
    for i, rel in enumerate(lib.get_section_by_name('.rela.plt').iter_relocations()):
        name = dyn.get_symbol(rel['r_info_sym']).name
        addresses.setdefault(name, 0x2ce0310 + i * 16)
    for reloc in obj.get_section_by_name('.rela.text').iter_relocations():
        name = symbols.get_symbol(reloc['r_info_sym']).name
        pos, kind = reloc['r_offset'], reloc['r_info_type']
        if (kind not in (282, 283) or name not in addresses or reloc['r_addend'] or
                not (BASE <= addresses[name] < LIMIT or 0x2ce0310 <= addresses[name] < 0x2ce1140 or
                     addresses[name] in (0x2b12024, 0x2b11fb8))):
            raise ValueError(f'unsupported room relocation {kind}: {name}')
        struct.pack_into('<I', code, pos, branch(BASE + pos, addresses[name], kind == 283))
    return code, addresses


def avatar_bridge(pc, reset):
    # x0=resolved player, x20=world, x22=Avatar+47264. x30 is already
    # saved by the prologue. Keep x0 intact for the local player's copy.
    # Reproduce the displaced load, returning to the original CBZ in both cases.
    return struct.pack('<8I',
        0x394042c8,  # ldrb w8, [x22, #16]
        0x350000c8,  # cbnz w8, ret
        0xa9bf7be0,  # stp x0, x30, [sp, #-16]!
        0xaa1403e1,  # mov x1, x20
        branch(pc + 16, reset, True),
        0xa8c17be0,  # ldp x0, x30, [sp], #16
        0x2a1f03e8,  # mov w8, wzr
        0xd65f03c0)  # ret


def patch(data):
    from elftools.elf.elffile import ELFFile
    from io import BytesIO
    off = Segments(data).offset_of
    for start, end, digest in CHECKS:
        if hashlib.sha256(data[off(start):off(end)]).hexdigest() != digest:
            raise ValueError(f'unexpected run-3 room code at {start:#x}')
    with tempfile.TemporaryDirectory() as tmp:
        obj = Path(tmp) / 'room.o'
        cc = shlex.split(os.environ.get('ROOM_CC', 'clang --target=aarch64-none-elf'))
        cmd = [*cc, '-std=c11', '-Oz', '-ffreestanding', '-ffixed-x18', '-fno-stack-protector',
               '-fno-pic', '-fno-unwind-tables', '-fno-asynchronous-unwind-tables',
               '-c', str(Path(__file__).with_suffix('.c')), '-o', str(obj)]
        if subprocess.run(cmd).returncode:
            raise ValueError('could not compile arm64 room adapter')
        with obj.open('rb') as stream:
            code, addresses = link_object(ELFFile(stream), ELFFile(BytesIO(data)))
    bridge = BASE + len(code)
    code.extend(avatar_bridge(bridge, addresses['room_avatar_reset']))
    if BASE + len(code) > LIMIT:
        raise ValueError('room adapter plus Avatar bridge exceeds ENet slot')
    out = bytearray(data)
    struct.pack_into('<I', out, off(AVATAR_LOAD), branch(AVATAR_LOAD, bridge, True))
    out[off(BASE):off(BASE) + len(code)] = code
    for pc, name in CALLS.items():
        word = branch(pc, addresses[name], pc != 0x1abf038) if name else 0xd503201f
        struct.pack_into('<I', out, off(pc), word)
    return bytes(out)
