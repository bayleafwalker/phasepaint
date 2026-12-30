"""Cairo PDF handout with Pango shaping and an optional native GLES view."""

import json
import math
import sys
from pathlib import Path
from hashlib import sha256

from gles import render as render_view
from typesetter import Context, Layout, png_image, version


PAGE_W, PAGE_H = 842, 595
INK = "#263331"
PAPER = "#fffdf7"


def color(context, value):
    context.set_source_rgb(*(int(value[i:i + 2], 16) / 255 for i in (1, 3, 5)))


def label(context, text, x, y, w, h, size, ink=INK, font="Sans", align="start",
          lang="en", strong=False, valign="center"):
    with Layout(context, text, font, size, w, align, lang, strong) as value:
        height = value.height
        dy = max(0, (h - height) / 2) if valign == "center" else 0
        context.save()
        context.rectangle(x, y, w, max(0, h))
        context.clip()
        color(context, ink)
        context.move_to(x, y + dy)
        value.show(context)
        context.restore()
        return {
            "height": height,
            "clipped": height > h,
            "missingGlyphs": value.missing,
            "lines": list(value.lines),
        }


def stroke_path(context, points):
    context.move_to(*points[0])
    for point in points[1:]:
        context.line_to(*point)


def readout(context, item, band):
    x, y, w, h = (item[key] for key in ("x", "y", "w", "h"))
    reading = item["reading"]
    value = reading["value"]
    lane = w * 0.72 if item["type"] == "ellipse" else w - 8
    width = max(106, lane)
    centre = max(width / 2, min(960 - width / 2, x + w / 2))
    top = y + h - band
    if width > lane:
        color(context, PAPER)
        context.rectangle(centre - width / 2, top, width, band)
        context.fill()
    if value is None:
        text = "Unavailable"
    else:
        text = str(value)
        joined = text + " " + reading["signal"]
        if len(joined) * 10 <= width:
            text = joined
    size = max(8, min(25, band * .64, width / (max(1, len(text)) * .7)))
    return label(context, text, centre - width / 2, top, width, band, size,
                 "#922b1e" if value is None else item["stroke"], "Monospace", "center", strong=True)


def shape(context, item):
    x, y, w, h = (item[key] for key in ("x", "y", "w", "h"))
    if item["type"] == "ellipse":
        context.new_sub_path()
        context.save()
        context.translate(x + w / 2, y + h / 2)
        context.scale(w / 2, h / 2)
        context.arc(0, 0, 1, 0, math.tau)
        context.restore()
    elif item["type"] == "box":
        r = 12
        context.new_sub_path()
        for cx, cy, turn in [(x + w - r, y + r, -1), (x + w - r, y + h - r, 0),
                             (x + r, y + h - r, 1), (x + r, y + r, 2)]:
            context.arc(cx, cy, r, turn * math.pi / 2, (turn + 1) * math.pi / 2)
        context.close_path()
    if item["type"] != "text":
        color(context, item["fill"])
        context.fill_preserve()
        color(context, item["stroke"])
        context.set_line_width(2.5)
        context.stroke()
    band = max(18, min(42, h * 0.43)) if item["reading"] else 0
    padding = 0 if item["type"] == "text" else w * .14 if item["type"] == "ellipse" else 10
    result = label(context, item["text"], x + padding, y, w - 2 * padding, h - band,
                   item["size"], item["stroke"], align=item["align"], lang=item["lang"],
                   strong=item["size"] >= 30)
    if band:
        result["readout"] = readout(context, item, band)
    return result


def diagram(context, items):
    labels = {}
    color(context, PAPER)
    context.rectangle(0, 0, 960, 540)
    context.fill()
    context.set_line_join(1)  # Round
    context.set_line_cap(1)
    for item in (item for item in items if item["type"] == "link"):
        color(context, item["stroke"])
        context.set_line_width(3)
        stroke_path(context, item["path"])
        context.stroke()
        context.save()
        context.translate(*item["path"][-1])
        context.rotate(item["angle"])
        stroke_path(context, [(0, 0), (-14, -7), (-14, 7)])
        context.close_path()
        context.fill()
        context.restore()
        if item["mark"] is not None:
            context.arc(*item["mark"], 7, 0, math.tau)
            context.fill_preserve()
            color(context, PAPER)
            context.set_line_width(2)
            context.stroke()
    for item in (item for item in items if item["type"] not in ("link", "ink")):
        labels[item["id"]] = shape(context, item)
    for item in (item for item in items if item["type"] == "ink"):
        color(context, item["stroke"])
        context.set_line_width(item["width"])
        stroke_path(context, item["points"])
        context.stroke()
    return labels


def bitmap_page(context, painting, output):
    rgba, driver = render_view(painting)
    w, h = painting["size"]
    label(context, painting["name"], 36, 35, PAGE_W - 72, 32, 24, strong=True)
    view = painting["camera"]
    detail = (
        f"World {painting['worldSize'][0]:,} × {painting['worldSize'][1]:,} cells. "
        f"View {view['x']:,}, {view['y']:,} · {view['w']:,} × {view['h']:,} cells. "
        f"Tick {painting['tick']:,} · phase {painting['frame']} at 240 Hz."
    )
    label(context, detail, 36, 77, PAGE_W - 72, 64, 14, valign="top")
    scale = min((PAGE_W - 72) / w, 390 / h)
    context.save()
    context.translate((PAGE_W - w * scale) / 2, 146)
    context.scale(scale, scale)
    png_image(context, output / "painting.png", rgba, w, h)
    context.restore()
    context.show_page()
    return {**{k: painting[k] for k in ("world", "worldSize", "camera", "tick", "frame", "size")},
            "driver": driver, "bytes": len(rgba), "sha256RGBA": sha256(rgba).hexdigest()}


def transcript(scene):
    blocks = [(scene["title"], "en"), (scene["heading"], "en"), (scene["caption"], "en")]
    blocks.append((scene["recording"], "en"))
    for item in scene["items"]:
        if item["type"] == "ink":
            continue
        if item["type"] == "link":
            blocks.append(("Connection " + item["endpoints"][0] + " → " + item["endpoints"][1], "en"))
            continue
        blocks.append((item["text"], item["lang"]))
        reading = item["reading"]
        if reading:
            value = "Unavailable" if reading["value"] is None else f"{reading['value']} {reading['unit']}"
            blocks.append((reading["signal"].capitalize() + " · " + value, "en"))
    return blocks


def transcript_pages(context, blocks):
    y = 0
    for text, lang in blocks:
        if not text:
            continue
        with Layout(context, text, "Sans", 12, PAGE_W - 76, "start", lang, False) as value:
            height = value.height
            lines = list(value.lines)
        if y and y + height > PAGE_H - 32:
            context.show_page()
            y = 0
        if not y:
            label(context, "Reading order", 36, 24, PAGE_W - 72, 34, 20, strong=True)
            y = 72
        # A deliberately long paragraph can span pages. Split on the native
        # layout's actual UTF-8 line boundaries, keeping each exact line.
        if height > PAGE_H - 104:
            for chunk in lines:
                if y + 22 > PAGE_H - 32:
                    context.show_page()
                    y = 40
                label(context, chunk, 38, y, PAGE_W - 76, 22, 12, lang=lang, valign="top")
                y += 22
        else:
            label(context, text, 38, y, PAGE_W - 76, height + 1, 12, lang=lang, valign="top")
            y += height + 6
    context.show_page()


def main(output, scene):
    title = scene["title"] or scene["heading"] or "Phasepaint handout"
    context = Context(output / "Handout.pdf", PAGE_W, PAGE_H, title)
    label(context, scene["heading"], 36, 24, 770, 36, 24, strong=True)
    label(context, scene["recording"], 36, 63, 770, 31, 12, valign="top")
    context.save()
    context.translate(36, 105)
    context.scale(770 / 960, 770 / 960)
    labels = diagram(context, scene["items"])
    context.restore()
    label(context, scene["caption"], 36, 545, 770, 40, 12, valign="top")
    context.show_page()
    blocks = transcript(scene)
    transcript_pages(context, blocks)
    (output / "Reading-order.txt").write_text("\n\n".join(text for text, _ in blocks if text) + "\n", encoding="utf-8")
    painting = bitmap_page(context, scene["painting"], output) if scene.get("painting") else None
    context.close()
    return {**version(), "labels": labels, "painting": painting}


if __name__ == "__main__":
    print(json.dumps(main(Path(sys.argv[1]), json.load(sys.stdin)), ensure_ascii=False))
