"""Generate the live experiments from the public lighthouse and analytic controls."""
from pathlib import Path
import numpy as np
from PIL import Image
from texture import compile_track, selectors
from paint import pack as score
from sunlight import compile_map, dunes
from convert import fit, pack
from check import examples

HERE = Path(__file__).resolve().parent


def build():
    bar = next(v for k, v in examples() if k == "bar")
    for phases in (16,96,384):
        model = fit(bar, 2, phases=phases)
        (HERE/f"bar{phases}.qfp.gz").write_bytes(pack(*model))
    (HERE/"dunes.qfp.gz").write_bytes(compile_map(dunes(),reuse=False))
    rgb = np.asarray(Image.open(HERE.parents[1]/'demo.png').convert('RGB'))
    masks = selectors(rgb)
    for name, wavelengths, direction in [('water',[7,14,28],(-.125,1.)),('clouds',[14,28,56],(.8,.6))]:
        options = dict(bandwidth=.85, spread=1.1, min_swing=.012) if name=='clouds' else {}
        track, info, _ = compile_track(rgb,masks[name],wavelengths,direction,**options)
        (HERE/f'{name}.qfp.gz').write_bytes(score(rgb,[track]))
        print(name,info)


if __name__ == '__main__':
    build()
