"""One-way presentation feedback on a small, input-transparent Wayland surface.

Linux, little endian. Only the public core, layer-shell v1 and presentation-time
v1 requests needed by this probe. Never obtains seat or screen-capture objects.
"""
import argparse
import array
import json
import mmap
import os
from pathlib import Path
import socket
import struct
import subprocess
import tempfile
import time

WIDTH, HEIGHT = 160, 80
SIZE = WIDTH * HEIGHT * 4
ROOT = Path(__file__).resolve().parents[2]


def words(*items):
    return struct.pack('<' + 'I'*len(items), *items)


def string(s):
    b = s.encode() + b'\0'
    return words(len(b)) + b + bytes(-len(b) % 4)


class Display:
    def __init__(self):
        self.socket = socket.socket(socket.AF_UNIX)
        self.socket.settimeout(3)
        self.socket.connect(os.path.join(os.environ['XDG_RUNTIME_DIR'], os.environ['WAYLAND_DISPLAY']))
        self.seq = 1
        self.globals = {}
        self.outputs = {}
        self.clock = None
        self.configured = False
        self.pending = {}
        self.registry = self.new()
        self.send(1, 1, words(self.registry))
        self.sync()
        for name in ('wl_compositor','wl_shm','zwlr_layer_shell_v1','wp_presentation'):
            if name not in self.globals:
                raise RuntimeError('Missing '+name)
        self.compositor = self.bind('wl_compositor')
        self.shm = self.bind('wl_shm')
        self.shell = self.bind('zwlr_layer_shell_v1')
        self.presentation = self.bind('wp_presentation')
        for global_id, version in self.globals['wl_output']:
            if version >= 4:
                self.outputs[self.bind('wl_output', global_id, 4)] = None
        self.sync()
        if self.clock != time.CLOCK_MONOTONIC:
            raise RuntimeError('Expected CLOCK_MONOTONIC')

    def new(self):
        self.seq += 1
        return self.seq

    def send(self, obj, op, data=b'', fd=None):
        msg = words(obj, ((8+len(data)) << 16) | op) + data
        ancillary = [] if fd is None else [(socket.SOL_SOCKET,socket.SCM_RIGHTS,array.array('i',[fd]))]
        n = self.socket.sendmsg([msg],ancillary)
        if n < len(msg):
            self.socket.sendall(msg[n:])

    def bind(self, name, global_id=None, version=1):
        obj = self.new()
        self.send(self.registry, 0, words(global_id or self.globals[name][0][0])+string(name)+words(version,obj))
        return obj

    def read(self, size):
        data = bytearray()
        while len(data) < size:
            part = self.socket.recv(size-len(data))
            if not part:
                raise RuntimeError('Short Wayland message')
            data.extend(part)
        return bytes(data)

    def wait(self, target):
        deadline = time.monotonic()+3
        while time.monotonic() < deadline:
            obj, header = struct.unpack('<II', self.read(8))
            opcode = header & 65535
            data = self.read((header>>16)-8)
            if obj == 1 and opcode == 0:
                raise RuntimeError('Wayland error '+repr(data))
            if obj == self.registry and opcode == 0:
                gid,n = struct.unpack_from('<II',data)
                name = data[8:8+n-1].decode()
                self.globals.setdefault(name,[]).append((gid,int.from_bytes(data[-4:],'little')))
            if obj in self.outputs and opcode == 4:
                self.outputs[obj] = data[4:].rstrip(b'\0').decode()
            if obj == getattr(self,'presentation',None) and opcode == 0:
                self.clock = int.from_bytes(data,'little')
            if obj == getattr(self,'layer',None):
                if opcode == 1:
                    raise RuntimeError('Output closed')
                self.send(obj,6,data[:4])
                self.configured = True
            if obj in self.pending:
                row = self.pending[obj]
                if opcode == 0:
                    row['output'] = self.outputs.get(int.from_bytes(data, 'little'))
                    continue
                row['received'] = time.monotonic_ns()
                if opcode == 1:
                    hi, lo, ns, refresh, seqh, seql, flags = struct.unpack('<7I',data)
                    row.update(shown=((hi<<32)+lo)*10**9+ns, refresh=refresh,
                               sequence=(seqh<<32)+seql, flags=flags)
                elif opcode == 2:
                    row.update(discarded=True)
                else:
                    raise RuntimeError('Unexpected feedback event')
                del self.pending[obj]
            if obj == target:
                return opcode, data
        raise TimeoutError('No matching Wayland feedback')

    def sync(self):
        callback = self.new()
        self.send(1,0,words(callback))
        self.wait(callback)

    def surface(self, output, fd, count):
        self.view, region, self.layer, pool = [self.new() for _ in range(4)]
        self.send(self.compositor,0,words(self.view))
        self.send(self.compositor,1,words(region))
        self.send(self.view,5,words(region))  # empty input region
        self.send(self.shell,0,words(self.layer,self.view,output,2)+string('phasepaint-measure'))
        self.send(self.layer,0,words(WIDTH,HEIGHT))
        self.send(self.layer,1,words(1|8))  # top right, zero exclusive zone
        self.send(self.shm,0,words(pool,count*SIZE),fd)
        self.buffers = []
        for i in range(count):
            buf = self.new()
            self.buffers.append(buf)
            self.send(pool,0,words(buf,i*SIZE,WIDTH,HEIGHT,4*WIDTH,1))
        self.send(self.view,6)
        if not self.configured:
            self.wait(self.layer)

    def commit(self, i, row, mode):
        feedback = self.new()
        self.send(self.view,1,words(self.buffers[i],0,0))
        self.send(self.view,2,words(0,0,WIDTH,HEIGHT))
        self.send(self.presentation,1,words(self.view,feedback))
        self.pending[feedback] = row
        target = feedback
        if mode != 'serial':
            target = self.new()
            self.send(self.view,3,words(target))
        row['sent'] = time.monotonic_ns()
        self.send(self.view,6)
        self.wait(target)
        if len(self.pending) > 4:
            raise RuntimeError('Feedback backlog')


def measure(d, output, count, mode):
    if output not in d.outputs.values() or not 1 <= count <= 480:
        raise ValueError('Choose an active output and 1–480 frames')
    fd = os.memfd_create('phasepaint-feedback')
    os.ftruncate(fd,SIZE*count)
    pack = ROOT/'experiments/living/ferry/last-ferry.qfp.gz'
    try:
        memory = mmap.mmap(fd,SIZE*count)
        d.surface(next(k for k,v in d.outputs.items() if v==output),fd,count)
    finally:
        os.close(fd)
    with memory, tempfile.TemporaryDirectory() as folder:
        Path(folder,'demo.qfp.gz').write_bytes(pack.read_bytes())
        env = dict(os.environ,PP_PACK_DIR=folder)
        proc = subprocess.Popen([env['PLAYER'],'--phase-stream','demo',str(count)],
                                stdin=subprocess.PIPE,stdout=subprocess.PIPE,env=env)
        rows = []
        try:
            for i in range(count):
                ready = time.monotonic_ns()
                requested = 0
                if mode == 'late' and len(rows)>=3:
                    # Updating a driver later may shorten the interval to presentation.
                    # Never infer the refresh from a target or advertised screen mode.
                    refresh=rows[-3].get('refresh',0)
                    if 0 < refresh < 50000000:
                        requested = refresh//2
                        time.sleep(requested/1e9)
                phase = words(i%32,32,i%8,8,i%14,14)
                start = time.monotonic_ns()
                proc.stdin.write(phase)
                proc.stdin.flush()
                rgba = proc.stdout.read(SIZE)
                drawn = time.monotonic_ns()
                if len(rgba)!=SIZE:
                    raise RuntimeError('Incomplete Blood frame')
                bgra = bytearray(rgba)
                bgra[0::4],bgra[2::4] = rgba[2::4],rgba[0::4]
                memory[i*SIZE:(i+1)*SIZE] = bgra
                row = dict(ready=ready,requested=requested,start=start,drawn=drawn)
                rows.append(row)
                d.commit(i, row, mode)
            while d.pending:
                d.wait(next(iter(d.pending)))
            proc.stdin.close()
            if proc.stdout.read(1) or proc.wait(timeout=2):
                raise RuntimeError('Invalid stream ending')
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait()
        return rows


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output')
    parser.add_argument('--count',type=int,default=144)
    parser.add_argument('--mode',choices=('serial','callback','late'),default='callback')
    args = parser.parse_args()
    display = Display()
    try:
        if args.output:
            print(json.dumps(measure(display,args.output,args.count,args.mode)))
        else:
            print(json.dumps(list(display.outputs.values())))
    finally:
        display.socket.close()
