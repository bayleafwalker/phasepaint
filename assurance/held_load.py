"""Measure interactive Last Ferry CPU time inside a private Weston instance."""
import os
from pathlib import Path
import resource
import shutil
import subprocess
import sys
import tempfile
import time


def measure(binary):
    def cpu():
        usage = resource.getrusage(resource.RUSAGE_CHILDREN)
        return usage.ru_utime + usage.ru_stime

    before = cpu()
    start = time.monotonic()
    with subprocess.Popen([binary,'--hz','144'],stderr=subprocess.PIPE, text=True) as child:
        try:
            log = child.communicate(timeout=8)[1]
            raise RuntimeError(f'player exited early: {log}')
        except subprocess.TimeoutExpired:
            child.terminate()
            try:
                log = child.communicate(timeout=3)[1]
            except subprocess.TimeoutExpired:
                child.kill()
                raise
    seconds, used = time.monotonic()-start, cpu()-before
    if child.returncode or 'Video wayland, renderer software' not in log or 'upload_calls ' not in log:
        raise RuntimeError(log)
    print(binary, round(seconds,3), 'wall seconds', round(used,3), 'CPU seconds',
          'upload_calls', log.split('upload_calls ')[-1].strip().split(' ns ')[0],flush=True)


def inside():
    old, new = sys.argv[2:]
    for binary in (old,new,new,old,old,new):
        measure(binary)
    Path(os.environ['XDG_RUNTIME_DIR'],'complete').touch()


def run():
    here = Path(__file__).resolve()
    with tempfile.TemporaryDirectory() as work:
        shutil.copyfile(here.parents[1]/'experiments/living/ferry/last-ferry.qfp.gz',Path(work)/'demo.qfp.gz')
        env = dict(os.environ, XDG_RUNTIME_DIR=work, PP_PACK_DIR=work, SDL_RENDER_DRIVER='software',
                   PP_UPLOAD_REPORT='1', PP_STATS='0', PP_EVENT_LOG='')
        for key in ('WAYLAND_SOCKET','WAYLAND_DISPLAY','DISPLAY','PP_FULL_UPLOAD'):
            env.pop(key,None)
        subprocess.run([os.environ.get('WESTON','weston'),'--backend=headless','--shell=kiosk',
            '--renderer=pixman','--width=1720','--height=720','--refresh-rate=144000',
            '--no-config','--idle-time=0','--socket=phase-display','--',sys.executable,
            here,'--inside',*sys.argv[1:]],env=env,check=True,timeout=85)
        if not Path(work,'complete').exists():
            raise RuntimeError('missing completion marker')


if __name__ == '__main__':
    if len(sys.argv)==3:
        run()
    elif len(sys.argv)==4 and sys.argv[1]=='--inside':
        inside()
    else:
        sys.exit('held_load.py OLD_PLAYER NEW_PLAYER')
