"""Make a small original dusk study with an obscured window and turning lamp."""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

if __package__:
    from .scene import init, paint
else:
    from scene import init, paint


def example(root):
    root.mkdir()
    folder = root / "stage"
    canvas = Image.new("RGB", (192, 108), "#434069")
    d = ImageDraw.Draw(canvas)
    for y, color in [(20, "#75517a"), (34, "#b26978"), (46, "#ec9879"), (77, "#2c3657")]:
        d.rectangle((0, y, 191, 107), color)
    d.ellipse((137, 12, 157, 32), "#ffe2a5")
    for i in range(40):
        d.point((i*37 % 192, i*13 % 34), "#ffe2a5")
    for x in range(-10, 210, 17):
        y = 33 + (x*29 % 21)
        d.polygon([(x-21, 76), (x, y), (x+24, 76)], "#494264")
    for i in range(35):
        x, y = 43*i % 192, 78+17*i % 30
        d.line((x, y, x+12, y), "#75517a")
    d.rectangle((38, 42, 110, 75), "#332946")
    d.polygon([(29, 47), (74, 19), (119, 47)], "#201e38")
    d.line((29, 46, 74, 18, 119, 46), "#f7b78a", 2)
    for x in [46, 68, 90]:
        d.rectangle((x, 51, x+12, 69), "#ffba62")
        d.line((x+6, 51, x+6, 69), "#60314c")
        d.line((x, 58, x+12, 58), "#60314c")
    d.rectangle((24, 74, 170, 77), "#201e38")
    d.line((112, 43, 149, 43, 149, 75), "#201e38", 2)
    d.line((131, 43, 131, 50), "#201e38")
    branch = Image.new("L", canvas.size)
    b = ImageDraw.Draw(branch)
    b.line((9, -3, 33, 37, 74, 52, 97, 52), 255, 6)
    b.line((32, 35, 57, 34, 69, 21), 255, 3)
    b.line((74, 50, 76, 80), 255, 5)
    for x, y in [(21, 17), (29, 30), (52, 34), (93, 52), (70, 23)]:
        for i in range(8):
            b.line((x, y, x-10+i*3, y+5+i%3*3), 255, 2)
    canvas.save(root / "rear.png")
    canvas.paste("#121829", mask=branch)
    canvas.save(root / "dusk.png")
    branch.save(root / "branch.png")
    paint.initialise(root / "dusk.png", folder, 77, None)
    init(folder, root / "branch.png", radius=12, rear=[1, 4])
    # Keep the weather maps from outlining the original branch on the water.
    for key in ("settle", "motion"):
        with Image.open(folder / (key+".png")) as im:
            field = im.copy()
        field.paste(0, mask=branch)
        field.save(folder / (key+".png"))
    texture = Image.new("RGBA", (48, 20), "#201e38")
    d = ImageDraw.Draw(texture)
    for i, color in enumerate(["#ffba62", "#c55c48", "#8c4757", "#ffe2a5"]):
        x = i*12
        d.rectangle((x+1, 2, x+10, 16), color)
        d.polygon([(x+5, 6), (x+8, 10), (x+5, 14), (x+3, 10)], "#fff1bd")
        d.line((x+1, 4, x+10, 4), "#60314c")
    texture.save(folder / "lamp.png")
    path = folder / "spatial.json"
    spec = json.loads(path.read_text())
    spec["surfaces"].insert(0, dict(kind="prism", id="lamp", x=125, y=50,
                                    gain=[1, 4], depth=175, mirror=78))
    path.write_text(json.dumps(spec, indent=2)+"\n")
    track = [dict(sample=i, camera=12-abs(i%48-24), weather="snow") for i in range(48)]
    (root / "pan.json").write_text(json.dumps(track, indent=2)+"\n")
    return folder


if __name__ == "__main__":
    example(Path(sys.argv[1]))
