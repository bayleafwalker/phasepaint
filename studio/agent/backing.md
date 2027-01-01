# Ask for missing paint

This optional local adapter accepts a [Studio spatial stage](../spatial/README.md).
It scans the independent camera, sway and turn poses and exports the exact exposed
rear addresses, including overscan. The generator can propose a whole plate.
Studio recomputes the allowed region from the stage and locks at import.

Run from the repository root with [Studio's Python dependencies](../requirements.txt).
This example uses the artist's original unobstructed plate and extends its edge
colours into the three columns of overscan on either side.

```sh
work=$(mktemp -d)
python3 studio/spatial/example.py "$work/dusk"
stage="$work/dusk/stage"
python3 studio/agent/backing.py prepare "$stage" "$work/request"
python3 - "$work" <<'PY'
import sys
from pathlib import Path
import numpy as np
from PIL import Image
work = Path(sys.argv[1])
rear = np.array(Image.open(work / 'dusk/rear.png'))
Image.fromarray(np.pad(rear, ((0, 0), (3, 3), (0, 0)), mode='edge')).save(work / 'plate.png')
PY
python3 studio/agent/backing.py apply "$stage" "$work/request" "$work/plate.png" "$work/repaired"
python3 studio/spatial/camera.py check "$work/repaired"
python3 -m unittest studio.agent.test_backing
```

For another provider, give it only `context.png` and `allowed.png` from the
request directory. Ask it to fill white pixels, preserving the camera,
illumination and joins. Supply one opaque RGB PNG with the exact request
dimensions. Black in the RGB context can mean unknown paint. Use the mask
to identify the actual target. The request keeps `missing.png` separately
so a reviewer can see any holes withheld by locks. Add the same
`--lock path.png` to both commands for extra protection. This must be an
aligned grayscale PNG, with 255 for locked and 0 for unlocked.

Use fresh output directories. The original stage remains unchanged. The new
stage stores accepted pixels as editable `fill` entries in `backing.json`.
Existing brush strokes and previous fills survive. The adapter reopens the
result, repeats the full exposure scan and records source, selection, lock,
candidate RGB and output digests in `repair.json`. A remaining locked hole
leaves an editable partial result and returns exit code 1. Check joins and
colour quality visually in the spatial editor before delivery.

The adapter runs on CPU using NumPy, Pillow and SciPy. Its cost scales with
canvas area, pose count and visible surfaces. The example scans 2,100 poses
and starts with 1,841 holes. There is no model download, network request or
provider fee. Any external generator incurs its own cost and licence terms.
Retain the provider, model version, usage rights and source credits alongside
the request when using third-party paint. A digest only identifies the data.
