"""Reopen a Blood capture and compare every source pixel with direct seeks."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

import numpy as np
from reel import START, assemble

HERE = Path(__file__).resolve().parent
FERRY = HERE.parents[1]/'experiments/living/ferry/last-ferry.qfp.gz'


def check(player, work):
    pack = work/'demo.qfp.gz'
    shutil.copyfile(FERRY, pack)
    env = dict(os.environ, PP_PACK_DIR=str(work), PP_EVENT_LOG='')

    def native(*args):
        return subprocess.check_output([player, *map(str,args)],env=env)

    def rejected(*args):
        result = subprocess.run(args,capture_output=True,env=env)
        if result.returncode != 2 or result.stdout:
            raise AssertionError(('expected clean rejection',args,result.returncode))

    for stride in ('0','-1','4294967296','x'):
        rejected(player,'--crop-stream','demo','1',stride)
    if native('--crop-stream','demo',8) != native('--crop-stream','demo',8,1):
        raise AssertionError('unit stride changed')
    for stride in (12,385,4294967295):
        raw = native('--crop-stream','demo',16,stride)
        for i,frame in enumerate(np.frombuffer(raw,'<u4').reshape(16,80,160)):
            full = np.frombuffer(native('--seek','demo',i*stride),'<u4').reshape(720,1720)
            np.testing.assert_array_equal(frame,full[:80,:160])

    editor = work/'capture.html'
    args = [sys.executable,HERE/'reel.py','blood',pack,editor,'--player',player,'--stride','12']
    for option in (['--stride','0'],['--frames','17'],['--stride','4294967295']):
        rejected(*args,*option)
        if editor.exists():
            raise AssertionError('invalid capture created output')
    subprocess.run(args,env=env,check=True)
    original = editor.read_text()
    doc = json.loads(original.split(START)[1].split('</script>')[0])
    if doc['ms'] != 2667 or doc['capture']['hz'] != 144 or doc['capture']['stride'] != 12:
        raise AssertionError('capture time or provenance changed')
    for row in doc['regions']:
        row['method']='footage'
    source = assemble(doc,False)[0]
    rgba = np.frombuffer(native('--crop-stream','demo',32,12),np.uint8).reshape(32,80,160,4)
    np.testing.assert_array_equal(source,rgba[:,:,:,:3])
    rejected(*args)
    if editor.read_text() != original:
        raise AssertionError('capture overwrote an existing file')
    packed = work/'compact.gz'
    subprocess.run([sys.executable,HERE.parents[1]/'blood-native/transport/lfd.py',
                    'pack',pack,packed],check=True)
    compact = work/'compact.html'
    subprocess.run([*args[:3],packed,compact,*args[5:]],env=env,check=True)
    restored = json.loads(compact.read_text().split(START)[1].split('</script>')[0])
    assert restored['capture']['sha256'] != doc['capture']['sha256']
    for row in restored['regions']:
        row['method']='footage'
    np.testing.assert_array_equal(assemble(restored,False)[0],source)
    print('48 independent seeks, 32 captured frames, stride bounds and existing output passed')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as work:
        check(Path(sys.argv[1]).resolve(), Path(work))
