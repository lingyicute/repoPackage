"""Run patched run-3 send/receive code against a temporary real WebSocket room.

Usage: python check_room.py /path/to/original/libBootloader.so
Requires Node 22, Unicorn, pyelftools and ROOM_CC (see README).
"""
import os
import threading
import select
import socket
import struct
import subprocess
import sys
import time
from pathlib import Path

from unicorn import Uc, UC_ARCH_ARM64, UC_MODE_ARM, UC_HOOK_CODE, UC_HOOK_INTR
from unicorn.arm64_const import (UC_ARM64_REG_X0 as X0, UC_ARM64_REG_PC as PC,
                                UC_ARM64_REG_SP as SP, UC_ARM64_REG_LR as LR)
import room_http

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = '''
import {startRoom} from './room/room.js'
import {JoinGamePacket} from './room/protocol/packets/index.js'
import {BinaryWriter} from './room/protocol/binary/BinaryWriter.js'
const sessionToken = Buffer.alloc(32, 7)
for (const id of [1, 2]) {
  const uuid = `00000000-0000-4000-8000-00000000000${id}`
  const writer = new BinaryWriter()
  JoinGamePacket.encode(writer, {uuid, sessionUuid: uuid, sessionToken, levelId: 1,
    levelStatus: 0x80, netVersion: {values: [0x1234]}, levelHash: 0xfedcba98,
    levelData: Buffer.from([1, 2, 3])})
  console.log(writer.toBuffer().toString('hex'))
}
import {createServer} from 'node:http'
const room = startRoom({allow:(_, t) => t.equals(sessionToken)})
const server = createServer().on('upgrade', room.upgrade)
server.listen(0, '127.0.0.1', () => console.log(server.address().port))
process.stdin.once('data', () => room.kick('00000000-0000-4000-8000-000000000001'))
'''

CONN, BUF, META = 0x4000000, 0x4004000, 0x4008000
STOP = 0x40ffff0


BRIDGE = """
import { WebSocket } from 'ws'
import { Socket } from 'node:net'
const ipc = new Socket({fd: Number(process.argv[1]), readable: true, writable: true})
const ws = new WebSocket(`ws://127.0.0.1:${process.argv[2]}/room/ws`)
let buffer = Buffer.alloc(0)
ws.on('open', () => ipc.on('data', chunk => {
  buffer = Buffer.concat([buffer, chunk])
  while (buffer.length >= 2) {
    const size = 2 + buffer.readUInt16LE()
    if (buffer.length < size) break
    ws.send(buffer.subarray(0, size))
    buffer = buffer.subarray(size)
  }
}))
ws.on('message', bytes => ipc.write(bytes.length ? bytes : Buffer.alloc(2)))
ws.on('error', () => ipc.destroy()).on('close', () => ipc.destroy())
ipc.on('error', () => ipc.destroy()).on('close', () => ws.terminate())
"""


def bridge(sock, port):
    # The abstract socket was accepted in this process (SO_PEERCRED).
    with sock:
        fd = sock.fileno()
        subprocess.run(['node', '--input-type=module', '-e', BRIDGE, str(fd), str(port)],
                       pass_fds=(fd,), cwd=ROOT, check=True)


class Client:
    def __init__(self, lib, port):
        u = self.u = Uc(UC_ARCH_ARM64, UC_MODE_ARM)
        u.mem_map(CONN, 0x100000)
        u.mem_map(0x5b8000, 4096)
        u.mem_write(0x5b8000, lib[0x5b8000:0x5b9000])
        for addr in (0x2a3f000, 0x2ad8000, 0x2ad9000, 0x2acd000, 0xe58000):
            u.mem_map(addr, 4096)
        u.mem_map(0x11f4000, 4096)
        u.mem_write(0x11f4000, lib[0x11f0000:0x11f1000])
        u.mem_map(0x1ab0000, 0x40000)
        u.mem_map(0x2aa0000, 0x20000)
        u.mem_map(0x29e0000, 0x10000)
        u.mem_map(0x2b10000, 0x10000)
        u.mem_map(0x2ce0000, 0x10000)
        for base, size in [(0x1ab0000, 0x40000), (0x2aa0000, 0x20000), (0x29e0000, 0x10000), (0x2b10000, 0x10000)]:
            u.mem_write(base, lib[base-0x4000:base-0x4000+size])
        self.port = port
        u.hook_add(UC_HOOK_CODE, self.intercept)
        u.hook_add(UC_HOOK_INTR, self.getpid)
        self.heap = 0x4020000
        self.pending = []
        self.writes = bytearray()
        self.call(0x1abf044, CONN)
        # Run the original create/connect call sites through the timeout setup.
        u.reg_write(X0 + 19, CONN)
        u.reg_write(X0 + 20, 0x12345678)
        u.mem_write(CONN + 0x14, struct.pack("<H", port))
        u.mem_write(STOP - 0x10000 + 0x44, struct.pack('<HH', 2, port) + socket.inet_aton('127.0.0.1'))
        u.mem_map(0x2e91000, 0x1000)
        self.call(0x1abe990, end=0x1abea28)
        # Run the actual stats prologue; stop before unrelated metric work.
        # A wrong count instead reaches the fatal path at 0x1add590/0x1add688.
        u.mem_map(0x302e000, 4096)
        u.mem_write(META + 0x28, struct.pack('<Q', META + 0x100))
        u.mem_write(META + 0x110, struct.pack('<Q', CONN))
        self.call(0x1add2dc, 0, META, end=0x1add574)  # connecting
        self.wait(0)
        self.call(0x1add2dc, 0, META, end=0x1add370)  # connected
        host, peer = struct.unpack('<QQ', u.mem_read(CONN + 0x18, 16))
        assert struct.unpack('<QQ', u.mem_read(host + 0x38, 16)) == (peer, 1)
        self.call(0x2ab0964, 0x4080000, 10)
        self.call(0x2ab0ae0, 0x40b0000)

    def getpid(self, u, interrupt, _):
        assert u.reg_read(X0 + 8) == 172
        u.reg_write(X0, os.getpid())

    def alloc(self, n):
        p = self.heap
        self.heap += (n + 15) & ~15
        return p

    def intercept(self, u, pc, size, _):
        # Stub logging, metrics and heap callbacks, not the packet codec.
        if pc < 0x2ce0000 and pc not in (0x2b1123c, 0x2b1129c, 0x2a3fa08, 0x2a3f880,
                0x1ace374, 0x2ad8698, 0x2ad9048, 0x2ad8bf0, 0x2ad8fd0, 0x2acdd48, 0xe585bc):
            return
        a, b, c, d = [u.reg_read(X0 + i) for i in range(4)]
        result = 0
        if pc == 0x2b1123c:
            result = self.alloc(a)
        elif pc == 0x2ce0c00:
            result = self.alloc(a * b)
        elif pc == 0x2ce0fe0:
            assert a == socket.AF_UNIX and b & 15 == 1
            self.sock = socket.socket(a, b, c)
            result = self.sock.fileno()
        elif pc == 0x2ce1010:
            self.sock.setsockopt(b, c, bytes(u.mem_read(d, 4)))
        elif pc == 0x2ce1000:
            address = bytes(u.mem_read(b, c))
            assert address[2:] == bytes(1) + f'r{os.getpid():010d}'.encode()
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as listener:
                listener.bind(address[2:])
                listener.listen()
                err = self.sock.connect_ex(address[2:])
                assert not err
                peer, _ = listener.accept()
                threading.Thread(target=bridge, args=(peer, self.port), daemon=True).start()
            u.mem_write(META + 16, struct.pack('<I', err))
            result = -1 if err else 0
        elif pc == 0x2ce0b90:
            result = META + 16
        elif pc == 0x2ce1030:
            poll = select.poll()
            poll.register(self.sock, select.POLLOUT)
            events = poll.poll(0)
            if events:
                u.mem_write(a + 6, struct.pack('<H', events[0][1]))
                result = 1
        elif pc == 0x2ce1040:
            u.mem_write(d, self.sock.getsockopt(b, c, 12 if c == socket.SO_PEERCRED else 4))
        elif pc == 0x2ce1020:
            u.mem_write(b, struct.pack('<qq', *divmod(time.monotonic_ns(), 10**9)))
        elif pc in (0x2ce1130, 0x2ce10e0):
            try:
                if pc == 0x2ce1130:
                    data = u.mem_read(b, min(c, 17))
                    result = self.sock.send(data, d)
                    self.writes.extend(data[:result])
                else:
                    data = self.sock.recv(min(c, 3), d)
                    u.mem_write(b, data)
                    result = len(data)
            except BlockingIOError as exc:
                u.mem_write(META + 16, struct.pack('<I', exc.errno))
                result = -1
        elif pc in (0x2ce0c40, 0x2ce0f90, 0x2ce0ee0):
            u.mem_write(a, bytes([b & 255]) * c if pc == 0x2ce0ee0 else bytes(u.mem_read(b, c)))
            result = a
        elif pc == 0x2ce0dd0:
            self.sock.close()
        elif pc in (0x2ce0e80, 0x2ce0560):
            result = 0
        elif pc >= 0x2ce0000 and pc != 0x2ce0b50:
            raise AssertionError(hex(pc))
        u.reg_write(X0, result)
        u.reg_write(PC, u.reg_read(LR))

    def call(self, pc, *args, end=STOP):
        u = self.u
        u.reg_write(SP, STOP - 0x10000)
        u.reg_write(LR, STOP)
        for i, arg in enumerate(args):
            u.reg_write(X0 + i, arg)
        try:
            u.emu_start(pc, end, count=200000)
        except Exception:
            print('PC', hex(u.reg_read(PC)), 'LR', hex(u.reg_read(LR)))
            raise
        assert u.reg_read(PC) == end
        return u.reg_read(X0)

    def send(self, kind, body):
        self.u.mem_write(BUF, body)
        self.call(0x1abf150, CONN, kind, BUF, len(body), 1, 0)

    def check_reset(self):
        # Synthetic game pointers, real trampoline, host, send and WSS record.
        u = self.u
        world, net, manager, player, slot = (META + i * 0x1000 for i in range(4, 9))
        for addr, value in [(world + 456, net), (net + 40, manager), (manager + 16, CONN)]:
            u.mem_write(addr, struct.pack('<Q', value))
        u.mem_write(player + 4, bytes([1]))
        for local, expected in [(1, b''), (0, b'\x01'), (1, b'')]:
            u.mem_write(slot + 16, bytes([local]))
            for _ in range(2):  # coalesced in the adapter
                u.reg_write(X0 + 20, world)
                u.reg_write(X0 + 22, slot)
                assert self.call(room_http.AVATAR_LOAD, player, end=room_http.AVATAR_LOAD + 4) == player
                assert u.reg_read(X0 + 8) == local
            self.writes.clear()
            ack = bytes([14, 2, 0, 3, 1])
            self.send(14, ack)
            self.call(0x1abf024, CONN)
            assert int.from_bytes(self.writes[:2], 'little') == 11 + len(expected)
            assert self.writes[8:] == ack + expected

    def avatar(self, state, base=1):
        window = 0x4080000
        if base != 1:
            self.call(0x2ab1d8c, window, base)
        self.u.mem_write(BUF, state)
        self.call(0x2aafb48, window, BUF, len(state))
        size = self.call(0x2ab0ec0, window, BUF, 0x2100)
        frame = bytes(self.u.mem_read(BUF, size))
        assert frame[1] == base, frame.hex()
        self.call(0x1ae79f8, CONN, 3, BUF, len(frame), 0)
        self.call(0x1abf024, CONN)

    def decode(self, frame):
        window = 0x40b0000
        self.u.mem_write(BUF, frame)
        self.call(0x2ab12e0, window, BUF, len(frame))
        size = self.call(0x2ab1c18, window, BUF, 0x2100)
        assert 0 < size <= 0x2100
        return bytes(self.u.mem_read(BUF, size))

    def check_election(self, key):
        # Type 8 has its own reader. Decode using run-3's NetLevelData codec
        # and run the exact comparison guarding disconnect reason 33.
        frame = self.wait(14, bytes([8, key, 0]))[3:]
        data = self.decode(frame)
        self.call(0x2ab0ae0, 0x40b0000)  # fresh player reader
        self.u.mem_write(BUF, data)
        stream, msg, local = META + 0x200, META + 0x400, META + 0x3000
        self.call(0x29e7ea8, stream, 0, BUF, len(data))
        self.call(0x1accdf8, msg, stream)
        assert self.u.mem_read(msg + 10, 1) == b'\x01'
        assert self.u.mem_read(msg + 26, 3) == bytes([1, 2, 3])
        self.u.mem_write(local + 16, struct.pack('<I', 0xfedcba98))
        assert self.call(0x1ad0644, local, msg + 12) == 1

    def wait(self, kind, prefix=b''):
        for index, (msg, body) in enumerate(self.pending):
            if msg == kind and body.startswith(prefix):
                return self.pending.pop(index)[1]
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline:
            if not self.call(0x1abf2cc, CONN, META, BUF, META + 4, 0x2100):
                time.sleep(0.001)
                continue
            msg, length = struct.unpack('<B3xI', self.u.mem_read(META, 8))
            body = bytes(self.u.mem_read(BUF, length))
            assert msg not in (0, 1) or msg == kind, (msg, body)
            if msg == kind and body.startswith(prefix):
                return body
            self.pending.append((msg, body))
        raise TimeoutError((kind, prefix))


def main():
    lib = room_http.patch(Path(sys.argv[1]).read_bytes())
    with subprocess.Popen(['node', '--input-type=module', '-e', FIXTURE], cwd=ROOT,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as server:
        try:
            first, second = [bytes.fromhex(server.stdout.readline()) for _ in range(2)]
            port = int(server.stdout.readline())
            a = Client(lib, port)
            a.send(3, first)
            a.wait(17, b'\x01\x01')
            b = Client(lib, port)
            b.send(3, second)
            assert b.wait(17, b'\x02') == a.wait(17, b'\x02')
            a.call(0x1abef84, CONN)
            b.call(0x1abef84, CONN)
            b.call(0x1abef84, CONN)
            state = bytes([9, 8, 7, 6])
            for client, key in [(a, 1), (b, 2)]:
                client.send(4, struct.pack('<B12xBI65x', key, 0x80, 1))
                client.check_election(key)
            a.avatar(state)
            b.avatar(bytes([0, 0, 42, 0, 0, 1]))
            assert b.decode(b.wait(14, bytes([3, 2, 0]))[3:]) == struct.pack('<BI', 1, len(state)) + state
            assert a.decode(a.wait(14, bytes([3, 1, 0]))[3:]) == struct.pack('<BI', 2, 6) + bytes([0, 0, 42, 0, 0, 1])
            ack = a.wait(14, bytes([14, 1, 0]))
            assert ack[3] == 2
            a.avatar(bytes([9, 8, 7, 5]), ack[3])
            # First-local-state sync can still have a copy of the first frame
            # queued. It must not be mistaken for a failed XOR update.
            latest = struct.pack('<BI', 1, 4) + bytes([9, 8, 7, 5])
            for _ in range(6):
                received = b.decode(b.wait(14, bytes([3, 2, 0]))[3:])
                if received == latest:
                    break
                assert received == struct.pack('<BI', 1, len(state)) + state
            else:
                raise AssertionError('missing updated state')
            b.check_reset()
            assert b.decode(b.wait(14, bytes([3, 2, 0]))[3:]) == latest
            b.call(0x1abefac, CONN)
            a.wait(7)
            server.stdin.write('kick\n')
            server.stdin.flush()
            a.wait(1)
            assert a.u.mem_read(CONN + 0x18, 16) == bytes(16)
            assert a.sock.fileno() == -1
            print('ARM64 WebSocket room OK')
        finally:
            server.terminate()


if __name__ == '__main__':
    main()
