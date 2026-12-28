"""Reproduce the mixed FFV1 control and seek the resulting native packs."""
from pathlib import Path
import tempfile
import subprocess
import os
from convert import decode, fit, lower, measure, pack, shared, render, rgba, expand

def main():
    with tempfile.TemporaryDirectory() as d:
        clip = Path(d)/'control.mkv'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=344x144:rate=24:duration=4',
                        '-c:v','ffv1',clip], check=True)
        src = decode(clip,4)
        for k, phases in [(16,16),(16,96),(16,384),(48,16)]:
            raw = fit(src,k,phases=phases,raw=True)
            model = lower(*raw,phases)
            predicted = render(*model)
            sizes = []
            for blob in (pack(*model), shared(*raw, phases)):
                sizes.append(len(blob))
                (Path(d)/'demo.qfp.gz').write_bytes(blob)
                for t in (0, 37, 191, 383):
                    output = subprocess.check_output([os.environ['PLAYER'],'--seek','demo',str(t)],
                              env={**os.environ,'PP_PACK_DIR':d})
                    if output != rgba(expand(predicted[:,t])):
                        raise AssertionError(f'wrong native output at tick {t}')
            print(k,phases,measure(src,model),sizes,flush=True)

if __name__ == '__main__':
    main()
