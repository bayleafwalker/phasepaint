"""Loopback viewer for paged camera paintings. No arbitrary file routes."""
import argparse
import json
from pathlib import Path
import sys
import zlib

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / 'blood-native/transport'))
from viewer import Viewer, ThreadingHTTPServer, resources
from revision import digest, read
from lfd import inflate, require


def camera_files(root, step=None, budget=None):
    profile = root / 'camera.json'
    require(profile.stat().st_size <= 1 << 20, 'Oversized camera profile')
    meta = json.loads(profile.read_bytes())
    pack = root / 'demo.qfp.gz'
    blob = read(pack)
    require(meta.get('pack') == digest(blob).hex(), 'Wrong camera edition')
    words = memoryview(inflate(blob)).cast('I')
    views, frames = meta['cameras'], meta['frames']
    require(isinstance(views, list) and 3 <= len(views) <= 65 and len(views) % 2 == 1 and
            all(type(c) is int and -32 <= c <= 32 for c in views)
            and views[len(views)//2] == 0 and views == sorted(set(views))
            and type(frames) is int and 1 <= frames <= 4096 // len(views)
            and type(meta['stride']) is int and 1 <= meta['stride'] <= 65535
            and meta['weather'] in ('clear','snow','rain','cloud','still')
            and len(words) >= 14 and words[4] == 2 and
            words[8] == frames*len(views) and words[11] == len(views)
            and [meta['width'],meta['height'],meta['hz']] == list(words[1:4]),
            'Invalid camera profile')
    # Use a private, already validated byte copy even if the file is replaced.
    if step is None:
        step = max(3, (frames*len(views)+383)//384)
    files = resources(pack, step, (32 << 20) if budget is None else budget)
    manifest = next(k for k in files if k.endswith('/pages.json'))
    info = files[manifest][1]
    layout = json.loads(info)
    require(layout['raw']['sha256'] == digest(words).hex(), 'Camera changed')
    sizes = [group['rawBytes'] for group in layout['groups']]
    if budget is None:
        # The index plus at most one page per clock covers every single view.
        budget = max(210000, sizes[0] + sum(sorted(sizes[1:])[-2:]))
    require(sizes[0] <= budget, 'Camera index exceeds cache budget')
    # Serve only the renderer and dependencies the stream page uses.
    for key in list(files):
        if key.startswith('/studio/') or key.endswith(('/viewer.mjs','/present.mjs')):
            del files[key]
    files['/studio/spatial/stream.css'] = ('text/css',(HERE/'stream.css').read_bytes())
    for name in ['stream.mjs', 'glide.mjs', 'shots.mjs']:
        files['/studio/spatial/'+name] = ('text/javascript', (HERE/name).read_bytes())
    files['/camera.json'] = ('application/json', json.dumps(dict(
        pack=meta['pack'],weather=meta['weather'],stride=meta['stride'],
        cameras=views,frames=frames,width=words[1],height=words[2],hz=words[3])).encode())
    page = (HERE/'stream.html').read_text().replace('__CACHE__',str(budget))
    page = page.replace('__PIN__',digest(info).hex()).replace('__URL__',manifest)
    files['/'] = ('text/html', page.encode())
    return files


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('camera',type=Path)
    parser.add_argument('--port',type=int,default=0)
    parser.add_argument('--step',type=int)
    parser.add_argument('--cache-bytes',type=int)
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error('Invalid local port')
    try:
        files = camera_files(args.camera,args.step,args.cache_bytes)
        with ThreadingHTTPServer(('127.0.0.1',args.port),Viewer) as server:
            server.files = files
            print(f'http://127.0.0.1:{server.server_port}/',flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except (ValueError,TypeError,KeyError,AttributeError,zlib.error,OSError) as exc:
        parser.error(str(exc))
