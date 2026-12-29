"""Prove ownership, loose clock control and saved-map replay against Blood."""

import argparse
import json
import os
import subprocess
import tempfile
from hashlib import sha256
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import label

from falls import compile_shot, measure, read
from falls_anchors import pins, segment
from falls_maps import SWATCHES

HERE = Path(__file__).parent


def rejects(call, msg):
    try:
        call()
    except ValueError as exc:
        assert msg in str(exc), str(exc)
    else:
        raise AssertionError("accepted " + msg)


def isolate(player, directory, owners, periods):
    """Sweep one clock at a time. Compare to simultaneous native playback."""
    h, w = owners.shape
    env = dict(os.environ, PP_PACK_DIR=str(directory.resolve()), PP_EVENT_LOG="")

    def run(command, n, request=None):
        data = subprocess.check_output(
            [player, command, "demo", str(n)], input=request, env=env
        )
        return np.frombuffer(data, "<u4").reshape(n, h, w)

    reference = run("--crop-stream", max(periods))
    counts = []
    for i, n in enumerate(periods):
        requests = np.zeros((n, len(periods), 2), "<u4")
        requests[:, :, 1] = periods
        requests[:, i, 0] = np.arange(n)
        scrub = run("--phase-stream", n, requests.tobytes())
        area = owners == i
        changed = np.any(scrub != scrub[:1], axis=0)
        assert not changed[~area].any(), "clock spilled into neighbouring owner"
        assert np.array_equal(scrub[:, area], reference[:n, area]), (
            "linked playback differs"
        )
        parts, total = label(area)
        visible = [
            int(np.count_nonzero(changed & (parts == k))) for k in range(1, total + 1)
        ]
        assert sum(visible) > 0, "no visible animation in a current"
        counts.append(visible)
    return counts, reference.view(np.uint8).reshape(max(periods), h, w, 4)[..., :3]


def synthetic(player, work):
    rng = np.random.default_rng(140)
    frames = np.full((24, 32, 32, 3), 32, np.uint8)
    frames[:, :, 16] = rng.integers(10, 250, (24, 32, 1), np.uint8)
    source = work / "slit.mkv"
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-s",
            "32x32",
            "-r",
            "12",
            "-i",
            "-",
            "-c:v",
            "ffv1",
            "-pix_fmt",
            "bgr0",
            source,
        ],
        check=True,
        input=frames.tobytes(),
    )
    records = [{"name": str(y), "strokes": [[[16, y]]]} for y in [4, 16, 27]]
    anchors = work / "slit.json"

    def write(records):
        anchors.write_text(json.dumps({"width": 32, "height": 32, "regions": records}))

    def build(path, **kwargs):
        return compile_shot(
            source,
            work / path,
            player,
            width=32,
            hz=12,
            frames=12,
            search=8,
            streams=3,
            only_selected=True,
            transport="small",
            **kwargs,
        )

    write(records)
    rejects(lambda: build("bad"), "no motion in a stream")
    report = build("slit", anchors=anchors)
    assert report["maps"]["anchors"]["regions"][0]["pinned"] == 1
    assert (
        build("again", anchors=work / "slit/anchors.png")["packSHA256"]
        == report["packSHA256"]
    )
    assert build("maps", maps=work / "slit")["packSHA256"] == report["packSHA256"]
    regions, _, _ = segment(frames[:22], anchors, 3)
    counts, _ = isolate(player, work / "slit", regions, report["periods"])
    assert sum(map(sum, counts)) == 32
    # Deliberately swap clock ownership and force the isolation oracle to fail.
    try:
        isolate(player, work / "slit", (regions + 1) % 3, report["periods"])
    except AssertionError as error:
        assert "spilled" in str(error)
    else:
        raise AssertionError("accepted an incorrect owner map")
    rejects(lambda: build("bad", anchors=anchors, maps=work / "slit"), "choose anchors")
    for value, reason in [
        ([[[16, 16]]], "overlapping"),
        ([[[16, 32]]], "outside"),
        ([[[True, 1]]], "outside"),
        ([], "missing"),
    ]:
        write([{"name": "extra", "strokes": value}, *records[1:]])
        rejects(lambda: pins(anchors, 32, 32, 3), reason)
    image = work / "test.png"
    pixels = np.zeros((32, 32, 4), np.uint8)
    Image.fromarray(pixels).save(image)
    rejects(lambda: pins(image, 32, 32, 3), "opaque")
    pixels[:, :, 3] = 255
    pixels[0, 0, 0] = 11
    Image.fromarray(pixels).save(image)
    rejects(lambda: pins(image, 32, 32, 3), "unknown")
    pixels[:, :, :3] = SWATCHES[np.indices((32, 32)).sum(0) % 3]
    Image.fromarray(pixels).save(image)
    rejects(lambda: build("bad", anchors=image), "fragmented")
    assert not (work / "bad").exists()
    print(
        "Concentrated motion, isolation, PNG and ownership replay, damage controls passed."
    )


def camera(source, player, folder):
    if (
        sha256(source.read_bytes()).hexdigest()
        != "139dd598202a51685835b024644f2738760aa5dd8c556d3ce7da82fa6f47322c"
    ):
        raise ValueError("unexpected camera control")
    anchors = HERE / "waterfall-anchors.json"
    if not folder.exists():
        compile_shot(
            source,
            folder,
            player,
            frames=49,
            streams=4,
            braid_samples=152,
            selected="balanced",
            only_selected=True,
            transport="small",
            balance_edges=True,
            anchors=anchors,
            marks=HERE / "waterfall.json",
        )
    report = json.loads((folder / "report.json").read_text())
    assert (
        sha256((folder / "demo.qfp.gz").read_bytes()).hexdigest()
        == report["packSHA256"]
    )
    frames = read(source, 320, 152, 12, 0)
    assert sha256(frames.tobytes()).hexdigest() == report["captureSHA256"]
    owners, _, facts = segment(frames[:113], anchors, 4)
    assert np.array_equal(
        np.asarray(Image.open(folder / "owners.png")), SWATCHES[owners]
    )
    assert facts == report["maps"]["anchors"]
    assert (
        facts["regions"][3]["enclosed"] == 1 and facts["regions"][1]["components"] == 2
    )
    counts, actual = isolate(player, folder, owners, report["periods"])
    assert all(count > 0 for group in counts for count in group)
    n = min(report["primary"])
    ref = frames[report["startSample"] : report["startSample"] + n]
    stats = measure(ref, actual[:n])
    assert all(report["trials"]["balanced"][k] == v for k, v in stats.items())
    print(
        json.dumps(
            {
                "sweeps": sum(report["periods"]),
                "active": counts,
                "aligned": stats,
                "island": measure(ref[:, owners == 3], actual[:n, owners == 3]),
            }
        )
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("player", type=Path)
    parser.add_argument("--source", type=Path)
    parser.add_argument("--existing", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as work:
        synthetic(args.player, Path(work))
        if args.source:
            camera(args.source, args.player, args.existing or Path(work) / "waterfall")
