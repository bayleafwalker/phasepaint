"""Offline edit, save, reopen and compare every pose with two delivery paths."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import tempfile

import numpy as np
from check_adaptive import example
from reel import START, assemble, bands, inspect, project, verify


def controls():
    t,y,x = np.indices((32,32,32))
    light = 128+np.rint(45*np.sin((x-t)*np.pi/8))+np.rint(50*np.cos((y+t)*np.pi/8))
    waves = np.repeat(light[...,None],3,3).astype(np.uint8)
    np.testing.assert_array_equal(bands(waves), waves)
    assert inspect(waves)['period']==16
    noise = np.random.default_rng(59).integers(256,size=waves.shape,dtype=np.uint8)
    drift = np.repeat((t*6)[...,None],3,3).astype(np.uint8)
    cut = waves.copy()
    cut[16:] = 0
    assert inspect(cut)['jump']==16 and inspect(cut)['seam']>100
    assert inspect(noise)['period'] is None
    assert inspect(drift)['period'] is None and inspect(drift)['drift']==96
    # Hold a diagonal crossing and check that a changed phase affects only
    # unprotected pixels, including in the partial tile at the right edge.
    doc = project(waves[:,:,:29],3200,16,2,1)
    row = doc['regions'][1]
    row.update(method='footage',hold=[i*13+i for i in range(13)])
    first,_ = assemble(doc)
    row['phase'] = 7
    second,_ = assemble(doc)
    expected = first.copy()
    expected[:,:16,16:] = np.roll(waves[:,:16,16:29],-7,axis=0)
    for i in range(13):
        expected[:,i,16+i] = waves[0,i,16+i]
    np.testing.assert_array_equal(expected,second)
    row.update(method='still', rate=-3)
    unrepaired,_ = assemble(doc)
    row['detail'] = [0,1,207]
    repaired,_ = assemble(doc)
    # First pixel is held, last pixel sits on two tile boundaries.
    unrepaired[:,0,16] = waves[0,0,16]
    for i,j in [(0,17),(15,28)]:
        unrepaired[:,i,j] = waves[(7-3*np.arange(32))%32,i,j]
    np.testing.assert_array_equal(repaired,unrepaired)
    for key,bad in [('phase',32),('hold',[208]),('method','unknown'),('x',15),('rate',5)]:
        old = row[key]
        row[key] = bad
        try:
            assemble(doc)
        except (ValueError,KeyError):
            pass
        else:
            raise AssertionError(f'accepted invalid {key}')
        row[key] = old


def workflow(work, player):
    def run(*args, fail=False):
        result = subprocess.run([sys.executable,Path(__file__).with_name('reel.py'),*args],
                                capture_output=True,text=True,cwd=work)
        assert bool(result.returncode)==fail, (args,result.stderr)
        return result.stderr if fail else result.stdout

    frames = example()
    subprocess.run(['ffmpeg','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s','160x32',
        '-r','10','-i','-','-c:v','ffv1','-pix_fmt','bgr0',work/'demo.mkv'],check=True,
        input=frames[:2].tobytes()+frames.tobytes())
    assert 'clip too short' in run('import','demo.mkv','bad.html','--ms','4000',fail=True)
    assert not (work/'bad.html').exists()
    run('import','demo.mkv','project.html','--ms','3200','--start','200')
    subprocess.run(['node',Path(__file__).with_name('check_reel.cjs'),work],check=True)
    revision = (work/'revision.html').read_text()
    doc = json.loads(revision.split(START)[1].split('</script>')[0])
    browser = np.frombuffer((work/'browser.rgb').read_bytes(),np.uint8).reshape(frames.shape)
    edited,_ = assemble(doc)
    np.testing.assert_array_equal(browser,edited)
    np.testing.assert_array_equal(browser[:,:,96:128],frames[(1-np.arange(32))%32,:,96:128])
    np.testing.assert_array_equal(browser[:,:,64:96],frames[:,:,64:96])
    assert len(doc['regions'][1]['hold'])==13
    assert doc['regions'][4]['method']=='rank2'
    run('seek','loop.html','still.ppm','--time','3200000000000000000000000000100')
    assert (work/'still.ppm').read_bytes()==b'P6\n160 32\n255\n'+browser[1].tobytes()
    run('video','loop.html','loop.mkv')
    actual = subprocess.check_output(['ffmpeg','-v','error','-i',work/'loop.mkv',
                                      '-pix_fmt','rgb24','-f','rawvideo','-'])
    assert actual==browser.tobytes()
    result = json.loads(run('native','revision.html','demo.qfp.gz','--player',player))
    assert result['speed_error_percent']==0 and result['paths']>0
    assert 'File exists' in run('native','revision.html','demo.qfp.gz',fail=True)
    damaged = browser.copy()
    damaged[0,0,0,0] ^= 1
    try:
        verify(player,(work/'demo.qfp.gz').read_bytes(),damaged,result['repeats'])
    except ValueError as exc:
        assert 'native mismatch at tick 0' in str(exc)
    else:
        raise AssertionError('one-pixel mutation escaped')
    print(result)
    print({f.name:f.stat().st_size for f in work.iterdir()})


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--player',type=Path,required=True)
    args = parser.parse_args()
    controls()
    with tempfile.TemporaryDirectory() as temp:
        workflow(Path(temp),args.player.resolve(strict=True))
