"""Prepare the Glasswater shoreline as a portable Map room project."""
from pathlib import Path
import sys
import numpy as np
from PIL import Image
import editor

folder = Path(sys.argv[1])
state = editor.start([folder / 'inlet.png'], 57, 26, folder / 'wing.png')
state['weather'] = 'rain'
state['config'].update(mirror=57, shore=True, sway=[0,1,3,4,5,4,2,0,-2,-4,-3,-1])
bank = np.asarray(Image.open(folder / 'bank.png'))[:,:,3] > 0
y,x = np.indices(bank.shape)
water = (~bank) & (y >= 54)
planes = dict(shore=128+np.rint((x-80)/32), pool=water*255,
              rain=((~bank) & (x>=78))*255, snow=((~bank) & (x>=78))*255,
              motion=water*12)
for key,plane in planes.items():
    state['maps'][key] = editor.encode(plane.astype('B'))
    state['edits'][key] = editor.encode(np.ones_like(bank,dtype='B'))
project = editor.archive(state)
restored = editor.unpack(project)
for weather in editor.WEATHER:
    restored['weather'] = weather
    print(weather,len(editor.build(restored)),len(editor.lighting(restored)))
(folder / 'inlet.zip').write_bytes(project)
(folder / 'demo.qfp.gz').write_bytes(editor.build(state))
