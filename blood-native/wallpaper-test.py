"""Check wallpaper mode in a headless sway. Nothing appears on your screen.
Large paintings come from assurance/large, so this runs from a checkout.

nix shell --inputs-from . nixpkgs#sway-unwrapped nixpkgs#grim -c \\
  python3 blood-native/wallpaper-test.py "$PLAYER"
"""
import gzip
import json
import os
from pathlib import Path
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time

player = sys.argv[1]
WIDE, HIGH, SCALE, HZ = 1720, 720, 2, 12
CONFIG = '''output HEADLESS-1 mode 3440x1440@60Hz position 0 0
output HEADLESS-2 mode 2560x1440@60Hz position 3440 0
'''


def until(check, what, limit=10):
    end = time.monotonic() + limit
    while time.monotonic() < end:
        value = check()
        if value:
            return value
        time.sleep(.05)
    raise AssertionError('Timed out: ' + what)


def children(pid):
    return Path(f'/proc/{pid}/task/{pid}/children').read_text().split()


def cpu_wakes(pid):
    return sum(int(line.split()[1]) for task in Path(f'/proc/{pid}/task').iterdir()
               for line in (task / 'status').read_text().splitlines()
               if line.startswith('voluntary_ctxt_switches'))


def seek(tick, memo={}):
    if tick not in memo:
        memo[tick] = subprocess.check_output([player, '--seek', 'demo', str(tick)])
    return memo[tick]


def rgb(rgba, columns):
    """Keep the named painted columns of each row, without alpha."""
    first, count = columns
    rows = []
    for y in range(HIGH):
        row = rgba[4*(WIDE*y+first):4*(WIDE*y+first+count)]
        out = bytearray(3*count)
        for c in range(3):
            out[c::3] = row[c::4]
        rows.append(bytes(out))
    return b''.join(rows)


def capture(env, output, columns):
    """Match one screenshot with the pose UTC asks for. Return its tick."""
    before = int(time.time()*HZ)
    data = subprocess.check_output(['grim', '-t', 'ppm', '-o', output, '-'], env=env)
    after = int(time.time()*HZ)
    magic, width, height, peak, pixels = parse(data)
    assert (magic, peak) == (b'P6', 255) and height == HIGH*SCALE and width == columns[1]*SCALE
    stride = 3*width
    painted = []
    for y in range(HIGH):
        row = pixels[SCALE*y*stride:(SCALE*y+1)*stride]
        assert row == pixels[(SCALE*y+1)*stride:(SCALE*y+2)*stride], 'Rows are not doubled'
        out = bytearray(stride//SCALE)
        for c in range(3):
            out[c::3] = row[c::3*SCALE]
            assert row[c::3*SCALE] == row[c+3::3*SCALE], 'Columns are not doubled'
        painted.append(bytes(out))
    got = b''.join(painted)
    # The screen may still hold the pose from just before the capture.
    for tick in range(before-2, after+1):
        if rgb(seek(tick), columns) == got:
            return tick
    raise AssertionError(f'{output} shows no pose from ticks {before-2} to {after}')


def cover(w, h, out_w, out_h):
    """The view a large painting shows on an output, and where it lands."""
    num, den = (out_h, h) if out_h*w > out_w*h else (out_w, w)
    if num >= den:
        vw, vh = min(w, -(-out_w*den//num)), min(h, -(-out_h*den//num))
        cols, rows = vw, vh
        shown = -(-vw*num//den), -(-vh*num//den)
    else:
        vw, vh = min(w, out_w*den//num), min(h, out_h*den//num)
        cols, rows = min(out_w, vw), min(out_h, vh)
        shown = out_w, out_h
    at = tuple(-((size-out)//2) for size, out in zip(shown, (out_w, out_h)))
    return ((w-vw)//2, (h-vh)//2, vw, vh), (cols, rows), shown, at


def large(env, output, out_w, out_h, path, memo={}):
    """Match a screenshot with a view of a large painting at UTC. Whole and
    unit scales compare every pixel. Others compare the middle of every cell
    in a seventh of the rows and columns, which no blending reaches."""
    header = gzip.decompress(path.read_bytes())[:16]
    _, w, h, hz = struct.unpack('<4I', header)
    view, (cols, rows), shown, (dx, dy) = cover(w, h, out_w, out_h)
    before = int(time.time()*hz)
    data = subprocess.check_output(['grim', '-t', 'ppm', '-o', output, '-'], env=env)
    after = int(time.time()*hz)
    magic, width, height, peak, pixels = parse(data)
    assert (magic, width, height, peak) == (b'P6', out_w, out_h, 255)
    exact = shown[0] % cols == 0 and shown[1] % rows == 0
    step = 1 if exact else 7
    for tick in range(before-2, after+1):
        key = path, tick, view, cols, rows
        if key not in memo:
            memo[key] = subprocess.check_output(
                [player, path, '--seek', 'demo', str(tick), *map(str, (*view, cols, rows))])
        rgba = memo[key]
        want = bytearray(3*cols*rows)
        for c in range(3):
            want[c::3] = rgba[c::4]
        if exact and shown == (cols, rows) == (out_w, out_h):
            same = pixels == want
        else:
            def cells():
                for j in range(0, rows, step):
                    sy = dy + (2*j+1)*shown[1]//(2*rows)
                    for i in range(0, cols, step):
                        sx = dx + (2*i+1)*shown[0]//(2*cols)
                        if 0 <= sx < out_w and 0 <= sy < out_h:
                            at, cell = 3*(out_w*sy+sx), 3*(cols*j+i)
                            yield pixels[at:at+3] == want[cell:cell+3]
            same = all(cells())
        if same:
            return tick, want != want[:3]*(cols*rows)
    raise AssertionError(f'{output} does not show {path.name} view {view} as {cols} x {rows}')


def bold(w, h):
    """Bands and a walker as large as the canvas, which any reduction shows."""
    plates = [{'kind': 'plate', 'id': f'band{i}', 'rect': [i*w//8, h//8*(i % 3), w//16, h//2],
               'color': color} for i, color in enumerate(('#ee4466', '#8899aa', '#55ffee') * 2)]
    return {'version': 2, 'id': 'bold', 'width': w, 'height': h, 'clocks': [{'id': 'walk'}],
            'events': [], 'layers': [
                {'kind': 'plate', 'id': 'ground', 'rect': [0, 0, w, h], 'color': '#123456'}, *plates,
                {'kind': 'pose', 'id': 'walker', 'clock': 'walk', 'rect': [0, 0, w//6, h//4],
                 'path': [[i*w//8, h*3//4 - i*h//16] for i in range(6)], 'color': '#ffcc44'}]}


def peak_mib(pid):
    for line in Path(f'/proc/{pid}/status').read_text().splitlines():
        if line.startswith('VmHWM:'):
            return int(line.split()[1])//1024


def parse(data):
    magic, size, peak, pixels = data.split(b'\n', 3)
    width, height = map(int, size.split())
    return magic, width, height, int(peak), pixels


class Hyprland:
    """Just enough of its two sockets to say which workspace is covered."""
    def __init__(self, run):
        base = run / 'hypr/test'
        base.mkdir(parents=True)
        self.full, self.listeners = 0, []
        for name, serve in (('.socket.sock', self.answer), ('.socket2.sock', self.listeners.append)):
            server = socket.socket(socket.AF_UNIX)
            server.bind(str(base / name))
            server.listen()
            threading.Thread(target=self.accept, args=(server, serve), daemon=True).start()

    def accept(self, server, serve):
        while True:
            serve(server.accept()[0])

    def answer(self, client):
        request = client.recv(64)
        text = ('Monitor HEADLESS-1 (ID 0):\n\tactive workspace: 1 (1)\n\n'
                'Monitor HEADLESS-2 (ID 1):\n\tactive workspace: 2 (2)\n\n') if request == b'/monitors' else (
                'Window a -> one:\n\tworkspace: 1 (1)\n\tfullscreen: 1\n\n'
                f'Window b -> two:\n\tworkspace: 2 (2)\n\tfullscreen: {self.full}\n\n'
                'Window c -> away:\n\tworkspace: 3 (3)\n\tfullscreen: 2\n\n')
        client.sendall(text.encode())
        client.close()

    def cover(self, full):
        self.full = full
        for client in self.listeners:
            client.sendall(b'activewindow>>x,y\nfullscreen>>1\n')


with tempfile.TemporaryDirectory() as root:
    run = Path(root)
    (run / 'config').write_text(CONFIG)
    env = {k: v for k, v in os.environ.items() if k not in
           ('WAYLAND_DISPLAY', 'DISPLAY', 'SWAYSOCK', 'PP_PACK_DIR', 'HYPRLAND_INSTANCE_SIGNATURE')}
    env.update(XDG_RUNTIME_DIR=root, WLR_BACKENDS='headless', WLR_HEADLESS_OUTPUTS='2',
               WLR_LIBINPUT_NO_DEVICES='1')
    log = open(run / 'sway.log', 'w')
    sway = subprocess.Popen(['sway', '-c', str(run / 'config')], env=env, stdout=log, stderr=log)
    wall = None
    try:
        env['SWAYSOCK'] = str(until(lambda: next(run.glob('sway-ipc*'), None), 'sway'))
        env['WAYLAND_DISPLAY'] = until(lambda: next((p.name for p in run.glob('wayland-?')), None), 'display')
        say = lambda *a: subprocess.run(['swaymsg', *a], env=env, check=True, stdout=subprocess.DEVNULL)
        bad = subprocess.run([player, '--wallpaper', 'NOWHERE'], env=env, capture_output=True, text=True)
        assert bad.returncode == 1 and 'No output named NOWHERE' in bad.stderr

        hypr = Hyprland(run)
        env['HYPRLAND_INSTANCE_SIGNATURE'] = 'test'
        wall = subprocess.Popen([player, '--wallpaper'], env=env, stderr=log)
        until(lambda: len(children(wall.pid)) == 2, 'one player per output')
        time.sleep(1)
        whole, middle = (0, 1720), (220, 1280)
        ticks = [capture(env, 'HEADLESS-1', whole), capture(env, 'HEADLESS-2', middle)]
        print('Both outputs match the pose for UTC, cropped and doubled exactly:', *ticks)

        hypr.cover(2)
        time.sleep(.5)
        wakes = [cpu_wakes(p) for p in children(wall.pid)]
        time.sleep(3)
        wakes = sorted(cpu_wakes(p)-w for p, w in zip(children(wall.pid), wakes))
        assert wakes[0] <= 2 and wakes[1] > 30, wakes
        print(f'Behind a fullscreen window: {wakes[0]} wakes in 3 s. Visible: {wakes[1]}.')
        hypr.cover(0)
        time.sleep(.5)
        capture(env, 'HEADLESS-2', middle)
        print('Uncovered: straight back to the pose for UTC')

        say('output', 'HEADLESS-2', 'disable')
        until(lambda: len(children(wall.pid)) == 1, 'the player to leave with its output')
        say('output', 'HEADLESS-2', 'enable')
        until(lambda: len(children(wall.pid)) == 2, 'the player to return')
        time.sleep(1)
        capture(env, 'HEADLESS-2', middle)
        print('Unplugged and replugged')

        os.kill(int(children(wall.pid)[0]), signal.SIGKILL)
        assert wall.wait(10) == 1
        print('A killed player stops the parent with an error, for systemd to restart')

        vectors = Path(__file__).resolve().parents[1] / 'assurance/large/vectors.py'
        subprocess.run([sys.executable, vectors, 'write', run / 'large'], check=True,
                       stdout=subprocess.DEVNULL)
        env.pop('HYPRLAND_INSTANCE_SIGNATURE')
        outputs = (('HEADLESS-1', 3440, 1440), ('HEADLESS-2', 2560, 1440))
        # The vectors at 4.3 billion pixels, one step past the plate and a
        # portrait, which is enlarged by an uneven amount. Their strokes are
        # too small to survive the reductions, so two bold canvases join them.
        paintings = [run / f'large/{name}.phasepaint' for name in ('area', 'limit', 'edge', 'portrait')]
        for name, size in (('bold-area', (65537, 65535)), ('bold-strip', (1048576, 4095))):
            scene = {**bold(*size), 'clocks': [{'id': 'walk'}]}
            path = run / f'large/{name}.phasepaint'
            path.write_bytes(subprocess.check_output(
                [player, '--compile', '12'], input=json.dumps(scene).encode()))
            paintings.append(path)
        # Paintings on a full-colour background, and any others named after PLAYER.
        subprocess.run([sys.executable, vectors.parents[1] / 'composite/vectors.py', 'write', run / 'composite'],
                       check=True, stdout=subprocess.DEVNULL)
        paintings += [run / f'composite/{name}.phasepaint' for name in ('crowd', 'strip')]
        paintings += map(Path, sys.argv[2:])
        for path in paintings:
            name = path.stem
            wall = subprocess.Popen([player, path, '--wallpaper'], env=env, stderr=log)
            until(lambda: len(children(wall.pid)) == 2, 'one player per output')
            time.sleep(1.5)
            ticks = [large(env, *output, path) for output in outputs]
            # And again at a later pose, from the retained frame.
            time.sleep(.5)
            ticks += [large(env, *output, path) for output in outputs]
            # Each case shows more than its background somewhere. The bold
            # canvases do so on both outputs.
            assert (all if name.startswith('bold') else any)(p for _, p in ticks) or name in ('area', 'limit'), \
                f'{name} is blank'
            memory = [peak_mib(p) for p in children(wall.pid)]
            assert max(memory) < 512, memory
            print(f'{name} covers both outputs with the view for UTC. '
                  f'Peak {max(memory)} MiB.')
            wall.terminate()
            wall.wait(10)
    except BaseException:
        print((run / 'sway.log').read_text()[-3000:], file=sys.stderr)
        raise
    finally:
        for process in (wall, sway):
            if process and process.poll() is None:
                process.terminate()
                process.wait(10)
