"""Local, opt-in mask proposals for editable Living v2 paintings."""

import base64
from copy import deepcopy
from hashlib import sha256
from importlib.util import find_spec
from io import BytesIO
import json
from pathlib import Path
import re


def _sam_manifest():
    manifest = Path(__file__).resolve().parents[1] / "SHA256SUMS"
    return {name: digest for digest, name in (line.split() for line in manifest.read_text().splitlines())
            if name.startswith("sam/")}


def discover(models=None):
    """Report prerequisites only. Discovery never imports inference or loads weights."""
    specs = [
        ("connected", "Four-connected seed colours", ["image", "points"]),
        ("difference", "Pixels changing between aligned plates", ["image", "alternate"]),
        ("sam2", "SAM 2.1 tiny with connected colour snapping", ["image", "points", "models"]),
    ]
    rows = []
    for name, description, required in specs:
        modules = ["numpy", "PIL", "scipy"]
        missing = []
        if name == "sam2":
            modules += ["torch", "transformers", "safetensors"]
            missing = [file for file in _sam_manifest() if models is None or not (Path(models) / file).is_file()]
        missing += [module for module in modules if find_spec(module) is None]
        rows.append(dict(id=name, description=description, required=required,
                         output="Living v2 binary mask", device="cpu", network=False,
                         cost="local CPU, no service fee", adapterLicense="MIT",
                         modelLicense="upstream terms, unspecified here" if name == "sam2" else None,
                         missing=missing, prerequisitesPresent=not missing))
    return rows


def _image(file, size, binary=False):
    import numpy as np
    from PIL import Image

    with Image.open(BytesIO(file) if isinstance(file, bytes) else file) as image:
        if (image.format != "PNG" or image.size != size or image.n_frames != 1
                or "transparency" in image.info):
            raise ValueError("Expected one aligned PNG")
        if binary:
            if image.mode != "L" or not np.isin(np.asarray(image), [0, 255]).all():
                raise ValueError("Expected a binary grayscale mask")
            return np.asarray(image) != 0
        if image.mode not in ("RGB", "RGBA") or (image.mode == "RGBA" and image.getextrema()[3] != (255, 255)):
            raise ValueError("Expected an opaque RGB or RGBA plate")
        return np.array(image.convert("RGB"))


def _sam(models, rgb, box, points):
    if models is None:
        raise ValueError("SAM 2 requires a local models directory")
    folder = Path(models)
    if not all((folder / name).is_file() for name in _sam_manifest()):
        raise ValueError("Missing local SAM 2 files")
    from studio import inference

    inference.verify(folder, mask_only=True)
    with inference.torch.device("cpu"):
        return inference.segment(folder, rgb, box, points)


def _hash(array):
    return sha256(array.tobytes()).hexdigest()


def propose(source, image, *, layer_id, color=None, provider="connected", points=(), tolerance=0,
            box=None, alternate=None, allowed=None, lock=None, models=None):
    """Propose a new mask or a scoped coverage edit on an existing static mask.

    Pass a validated Project.export() source and aligned PNG paths or bytes.
    Always inspect the candidate before accepting an edit or using a new project.
    """
    import numpy as np
    from studio import review

    width, height = size = source["width"], source["height"]
    if (source["version"] != 2 or type(width) is not int or type(height) is not int or
            not 1 <= width <= review.W or not 1 <= height <= review.H):
        raise ValueError("Expected Living v2 dimensions up to 1720 × 720")
    if not re.fullmatch("[a-z][a-z0-9-]{0,47}", layer_id):
        raise ValueError("Invalid layer ID")
    candidate = deepcopy(source)
    target = next((layer for layer in candidate["layers"] if layer["id"] == layer_id), None)
    creating = target is None
    if creating:
        if len(candidate["layers"]) >= 64 or not re.fullmatch("#[0-9a-fA-F]{6}", color or ""):
            raise ValueError("A new layer requires a free slot and #RRGGBB colour")
    elif target["kind"] != "mask" or color is not None:
        raise ValueError("Existing targets support static mask coverage only")
    if box is None:
        box = (0, 0, width, height)
    if len(box) != 4 or not all(type(v) is int for v in box):
        raise ValueError("Expected integer [left, top, right, bottom]")
    left, top, right, bottom = box
    if not (0 <= left < right <= width and 0 <= top < bottom <= height):
        raise ValueError("Box outside painting")
    if type(tolerance) is not int or not 0 <= tolerance <= 255:
        raise ValueError("Expected integer tolerance in 0..255")

    rgb = _image(image, size)
    scope = np.zeros((height, width), bool)
    scope[top:bottom, left:right] = True
    inputs = {"rgb": _hash(rgb)}
    for key, file in (("allowed", allowed), ("lock", lock)):
        if file is not None:
            plane = _image(file, size, binary=True)
            inputs[key] = _hash(plane)
            scope &= plane if key == "allowed" else ~plane
    if not creating:
        x, y, w, h = target["rect"]
        inside = np.zeros_like(scope)
        inside[y:y+h, x:x+w] = True
        scope &= inside
    if not scope.any():
        raise ValueError("No writable pixels")
    provenance = dict(provider=provider, box=list(box), tolerance=tolerance, inputs=inputs,
                      sourceJsonSha256=sha256(json.dumps(source, separators=(",", ":"), ensure_ascii=False)
                                              .encode()).hexdigest())
    if provider == "difference":
        if alternate is None or points or models is not None:
            raise ValueError("Difference requires an alternate plate and no seeds or models")
        other = _image(alternate, size)
        inputs["alternate"] = _hash(other)
        selected = np.max(np.abs(rgb.astype(np.int16) - other), axis=2) > tolerance
    elif provider in ("connected", "sam2"):
        if alternate is not None or (provider == "connected" and models is not None):
            raise ValueError("Unexpected provider inputs")
        if not 1 <= len(points) <= 8:
            raise ValueError("Expected 1–8 seed points")
        for point in points:
            if len(point) != 2 or any(type(v) is not int for v in point):
                raise ValueError("Expected integer seed coordinates")
            px, py = point
            if not (left <= px < right and top <= py < bottom):
                raise ValueError("Seed outside box")
        provenance["points"] = [list(point) for point in points]
        raw = None
        if provider == "sam2":
            raw, score = _sam(models, rgb, box, points)
            if raw.shape != scope.shape or raw.dtype != bool or not np.isfinite(score):
                raise ValueError("Invalid SAM 2 proposal")
            provenance.update(modelFiles=_sam_manifest(), score=float(score), rawMask=_hash(raw))
        # The existing review helper allocates its demo canvas. Keep the aligned part.
        selected = review.connected(rgb, box, points, tolerance, raw)[:height, :width]
    else:
        raise ValueError("Unknown mask provider")

    # Enforce the write boundary after snapping, even for an overbroad model result.
    changed = selected & scope
    if not changed.any():
        raise ValueError("No selected pixels in writable scope")
    operations = []
    if creating:
        xs = np.flatnonzero(changed.any(axis=0))
        ys = np.flatnonzero(changed.any(axis=1))
        x, y = int(xs.min()), int(ys.min())
        w, h = int(xs.max()) - x + 1, int(ys.max()) - y + 1
        target = dict(id=layer_id, kind="mask", rect=[x, y, w, h], color=color)
        candidate["layers"].append(target)
        coverage = changed[y:y+h, x:x+w].astype(np.uint8) * 255
    else:
        previous = np.frombuffer(base64.b64decode(target["coverage"], validate=True), np.uint8).reshape(h, w)
        coverage = np.where(scope[y:y+h, x:x+w], changed[y:y+h, x:x+w].astype(np.uint8) * 255, previous)
        changed = coverage != previous
        if not changed.any():
            raise ValueError("Coverage unchanged")
    target["coverage"] = base64.b64encode(coverage.tobytes()).decode("ascii")
    if not creating:
        operations.append(dict(op="set", id=layer_id, field="coverage", value=target["coverage"]))
    provenance.update(layer=layer_id, changedPixels=int(changed.sum()), coverageSha256=_hash(coverage))
    return dict(source=candidate, operations=operations, provenance=provenance)
