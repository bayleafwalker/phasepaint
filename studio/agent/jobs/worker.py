"""One explicitly assigned local Studio mask job. Never accepts an edit."""

import argparse
from base64 import b64decode, b64encode
from io import BytesIO
import json
from pathlib import Path

from studio.agent.phasepaint import Studio
from studio.agent.providers import propose


def action(studio, project, job, name, **options):
    return studio._call("generate", project=project, recipe="mask", action=name, job=job, **options)


def _bytes(value, size):
    if not isinstance(value, str) or len(value) != 4 * ((size + 2) // 3):
        raise ValueError("Invalid worker input size")
    data = b64decode(value, validate=True)
    if len(data) != size:
        raise ValueError("Invalid worker data")
    return data


def compute(packet, *, sam_models=None):
    """Run on a minimal packet. Local model paths only come from the operator."""
    if set(packet) != {"width", "height", "provider", "claim", "images", "box", "points", "tolerance", "allowed"}:
        raise ValueError("Unexpected worker fields")
    w, h, provider = packet["width"], packet["height"], packet["provider"]
    if (type(w) is not int or type(h) is not int or
            not 1 <= w <= 1720 or not 1 <= h <= 720 or w * h > 65536):
        raise ValueError("Image exceeds local worker limits")
    if provider not in ("connected", "difference", "sam2"):
        raise ValueError("Unknown provider")
    if provider == "sam2" and sam_models is None:
        raise ValueError("Local SAM 2 models were not enabled for this assignment")
    if len(packet["images"]) != (2 if provider == "difference" else 1):
        raise ValueError("Incorrect number of images")
    from PIL import Image

    def png(value, mode):
        data = _bytes(value, w * h * len(mode))
        file = BytesIO()
        Image.frombytes(mode, (w, h), data).save(file, "PNG")
        return file.getvalue()

    plates = [png(image, "RGB") for image in packet["images"]]
    # Generate a selection independently of the original project. Only Studio
    # sees the layer stack, previous coverage, job destination or author brief.
    selection = propose(dict(version=2, width=w, height=h, layers=[]), plates[0],
                        provider=provider, color="#ffffff", layer_id="selection",
                        allowed=png(packet["allowed"], "L"), points=packet["points"],
                        tolerance=packet["tolerance"], box=packet["box"],
                        alternate=plates[1] if len(plates) == 2 else None,
                        models=sam_models if provider == "sam2" else None)
    layer = selection["source"]["layers"][0]
    x, y, width, height = layer["rect"]
    cropped = Image.frombytes("L", (width, height), _bytes(layer["coverage"], width * height))
    coverage = Image.new("L", (w, h))
    coverage.paste(cropped, (x, y))
    return dict(claim=packet["claim"], coverage=b64encode(coverage.tobytes()).decode("ascii"))


def work(studio, project, job, *, sam_models=None):
    packet = action(studio, project, job, "pull")["packet"]
    result = compute(packet, sam_models=sam_models)
    return action(studio, project, job, "finish", result=result)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project")
    parser.add_argument("job")
    parser.add_argument("--sam-models", type=Path)
    args = parser.parse_args()
    print(json.dumps(work(Studio(), args.project, args.job, sam_models=args.sam_models)))
