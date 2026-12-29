"""Small independent controls, plus an optional locally supplied waterfall."""

import argparse
import hashlib
import itertools
import json
import os
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter

from falls import (
    compile_shot,
    contrast_guard,
    encode,
    paint,
    palette,
    read,
    render,
    verify,
    window,
)
from falls_braid import braid, crest
from falls_review import crossings, materialize, palette_reference, recurrence


def rejects(call, reason):
    try:
        call()
    except ValueError as exc:
        assert reason in str(exc), str(exc)
    else:
        raise AssertionError("missing failure: " + reason)


def controls(player):
    rng = np.random.default_rng(42)
    signal = rng.integers(10, 230, (64, 8, 16, 3), np.uint8)
    primary = [12, 13, 14]
    at, region, _ = window(signal, primary, 64)
    paths, _ = braid(signal, region, at, primary)
    assert len(set(map(len, paths))) == 3
    for route, n in zip(paths, primary, strict=True):
        assert np.array_equal(route[:n], np.arange(at, at + n))
        assert (
            len(np.unique(route)) == len(route)
            and min(route) > 0
            and max(route) < len(signal) - 1
        )
    rejects(lambda: window(signal, primary, 20), "insufficient")
    rejects(lambda: braid(signal, region, 1, primary), "not enough")
    m = np.ones((8, 16), bool)
    ids = np.ones((48, 8, 16), np.uint8)
    ids[0] = 0
    vals = np.full((1, 3), 255, np.uint8)
    assert (
        crest(np.zeros((8, 16, 3), np.uint8), ids, vals, m, 12, None)["fourSecondRMS"]
        == 0
    )
    flat = np.zeros((32, 8, 16, 3), np.uint8)
    rejects(lambda: window(flat, [8]), "no moving")
    cut = flat.copy()
    cut[16:] = 255
    rejects(lambda: window(cut, [8]), "cut")
    colors = np.array([[3, 5, 8], [92, 73, 55]], np.uint8)
    idx = np.array([0, 1, 1, 1, 0, 0, 1])
    raw = colors[idx]
    np.testing.assert_array_equal(palette_reference(raw[None, None], colors)[0, 0], raw)
    rejects(lambda: palette_reference(flat, np.zeros((257, 3), np.uint8)), "8-bit")
    # Independently enumerate every legal labelling for a tiny Viterbi problem.
    mask = np.array([[True, False, True, True, True, True, True]])
    base = np.full((1, 7, 3), 36, np.uint8)
    rhs = rng.integers(0, 100, (2, 1, 7, 3), np.uint8)
    answer = paint(rhs, base, mask, colors, 120)
    choices = np.vstack([base[0, 0], colors])
    for predicted, src in zip(answer[:, 0], rhs[:, 0]):

        def cost(ids, src=src):
            squared = np.square(choices[ids].astype(float) - src).sum() / 3
            return squared + 120 * np.count_nonzero(
                (ids != np.roll(ids, 1)) & (ids > 0) | ((np.arange(7) == 0) & (ids > 0))
            )

        best = min(
            cost(np.array(ids))
            for ids in itertools.product(range(3), repeat=7)
            if ids[1] == 0
        )
        np.testing.assert_allclose(cost(predicted), best)
    # Exact control over the whole 12-tick joint schedule, including common factors.
    a, b = np.zeros((4, 2, 4), np.uint8), np.zeros((6, 2, 4), np.uint8)
    a[:, 0, 1] = [1, 2, 0, 2]
    b[:, 0, 2] = [0, 2, 1, 1, 2, 0]
    layers = [(colors, a), (colors, b)]
    base = np.zeros((2, 4, 3), np.uint8)
    film = np.stack([render(base, layers, t) for t in range(12)])
    owners, motions = materialize(base, layers)
    rejects(lambda: materialize(base, [layers[0], layers[0]]), "overlapping")
    result = recurrence(motions, 12)
    pixels = film[:, owners >= 0].astype(float)
    expected = [
        np.sqrt(np.mean(np.square(np.roll(pixels, i, 0) - pixels)))
        for i in range(2, 12)
    ]
    assert result["closestRMS"] == round(float(min(expected)), 3)
    assert round(float(expected[result["closestTick"] - 2]), 3) == result["closestRMS"]
    regions = np.array([[0, 0, 1, 1], [0, 0, 1, 1]])
    edge = crossings(film, regions, base, layers)[0]
    assert (
        edge["reachable"] == 12
        and edge["mean"] == edge["source"]
        and edge["peak"] == edge["sourcePeak"]
    )
    blob, _ = encode(base, layers, 12)
    verify(player, blob, base, layers)
    broken = base.copy()
    broken[1, 3] = 50
    rejects(lambda: verify(player, blob, broken, layers), "Blood mismatch")
    # A perfect correlation across a proposed cut should be softened, while
    # already independent or anti-correlated effects need no compensation.
    f = rng.integers(0, 256, (32, 8, 1, 3), np.uint8).repeat(16, 2)
    region = (np.indices((8, 16))[1] >= 8).astype(np.uint8)
    corrected = contrast_guard(f, region)
    assert corrected[:, :, 7].std() < 0.4 * f[:, :, 7].std()
    assert np.array_equal(corrected[:, :, :5], f[:, :, :5])
    f[:, :, 8:] = 255 - f[:, :, 8:]
    assert np.array_equal(contrast_guard(f, region), f)
    with tempfile.TemporaryDirectory() as work:
        source = Path(work) / "signal.mkv"
        output = Path(work) / "painting"
        frames = rng.integers(20, 240, (32, 8, 16, 3), np.uint8)
        frames[:, :2] = 7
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
                "16x8",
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
        rejects(lambda: read(source, 17, 18, 12, 0), "width")
        rejects(lambda: read(source, 16, 33, 12, 0), "short")
        rejects(lambda: compile_shot(source, output, player, streams=6), "stream count")
        assert not output.exists()
        report = compile_shot(source, output, player, width=16, frames=12, search=8)
        assert all(t["nativeChecks"] == 18 for t in report["trials"].values())
        rejects(lambda: compile_shot(source, output, player), "already exists")
    print(
        "Synthetic film, span optimum, palette, timing, crossings, seam guard, Blood and failure controls passed."
    )


def camera(source, player):
    if (
        hashlib.sha256(source.read_bytes()).hexdigest()
        != "139dd598202a51685835b024644f2738760aa5dd8c556d3ce7da82fa6f47322c"
    ):
        raise ValueError("unexpected camera control")
    with tempfile.TemporaryDirectory() as work:
        for streams, n in [(3, 32), (5, 49)]:

            def build(raw, streams=streams, n=n):
                return compile_shot(
                    source,
                    Path(work) / f"{streams}-{raw}",
                    player,
                    streams=streams,
                    frames=n,
                    marks=Path(__file__).with_name("waterfall.json"),
                    raw_cuts=raw,
                )

            first, revision = build(True), build(False)
            assert first["sha256"] == revision["sha256"]
            trial = revision["trials"]
            assert (
                trial["faithful"]["bytes"]
                > trial["balanced"]["bytes"]
                > trial["spare"]["bytes"]
            )
            t = trial["balanced"]
            for prev, new in zip(
                first["trials"]["balanced"]["interfaces"], t["interfaces"], strict=True
            ):
                assert prev["edges"] == new["edges"] and prev["source"] == new["source"]
                assert abs(new["source"] - new["mean"]) < abs(
                    prev["source"] - prev["mean"]
                )
                assert new["peak"] < prev["peak"]
            fall = t["marks"]["Falling water"]
            assert abs(fall["motion"] / fall["sourceMotion"] - 1) < 0.05
            print(json.dumps(revision))
        compare_braid(
            source, player, Path(work) / "5-False", Path(work) / "braid", revision
        )


def native_repeats(source, player, original, output):
    """Measure the complete native crops independently of the compiler's predictions."""
    clip = read(source, 320, 114, 12, 0)
    periods = [47, 48, 49, 50, 51]
    at, regions, _ = window(clip, periods)
    mask = clip[at : at + 51].var(0).mean(-1) > 25

    def inspect(folder):
        raw = subprocess.check_output(
            [player, "--crop-stream", "demo", "320"],
            env=dict(os.environ, PP_PACK_DIR=str(folder), PP_EVENT_LOG=""),
        )
        data = np.frombuffer(raw, np.uint8).reshape(320, 180, 320, 4)
        same = []
        for i, lag in enumerate(periods):
            pixels = data[:, mask & (regions == i)]
            same.append(int((pixels[:-lag] == pixels[lag:]).all((1, 2)).sum()))
        weights = np.array([0.2126, 0.7152, 0.0722], np.float32)
        luma = gaussian_filter(
            data[:, :, :, :3].astype(np.float32) @ weights, (0, 1.15, 1.15)
        )[:, mask]

        def score(t):
            return round(float(np.sqrt(np.mean(np.square(luma[t:] - luma[:-t])))), 3)

        return {
            "exact": same,
            "fourSeconds": score(48),
            "oldLags": [score(i) for i in periods],
        }

    before, after = inspect(original), inspect(output)
    assert before["exact"] == [320 - i for i in periods] and not any(after["exact"])
    assert min(after["oldLags"]) > max(before["oldLags"])
    print(json.dumps({"grove": before, "braid": after}))


def check_indexed(source, raw, report):
    # Recompute errors from native bytes with signed differences and float64 sums.
    at = report["startSample"]
    clip = read(source, 320, 114, 12, 0)[at:at+47]
    indexed = palette_reference(clip, palette(clip, 256))
    actual = np.frombuffer(raw, np.uint8).reshape(47, 180, 320, 4)[..., :3]
    for ref, key in [(clip, None), (indexed, "versusIndexed256")]:
        stats = report["trials"]["balanced"]
        if key:
            stats = stats[key]
        error = actual.astype(np.float64) - ref
        assert round(float(np.sqrt(np.mean(error**2))), 3) == stats["rgbRMSE"]
        assert round(float(np.sqrt(np.mean(np.diff(error, axis=0)**2))), 3) == stats["changeRMSE"]


def compare_braid(source, player, original, output, grove):
    compiled = compile_shot(
        source,
        output,
        player,
        streams=5,
        frames=49,
        braid_samples=152,
        marks=Path(__file__).with_name("waterfall.json"),
    )
    assert compiled["sha256"] == grove["sha256"]

    def capture(folder):
        return subprocess.check_output(
            [player, "--crop-stream", "demo", "47"],
            env=dict(os.environ, PP_PACK_DIR=str(folder), PP_EVENT_LOG=""),
        )

    raw = capture(output)
    assert capture(original) == raw
    check_indexed(source, raw, compiled)
    old = grove["trials"]["balanced"]["seams"]
    new = compiled["trials"]["balanced"]["seams"]
    for a, b in zip(old, new, strict=True):
        assert a["crest"]["minimumRMS"] == 0 and b["crest"]["minimumRMS"] > 0
        assert b["crest"]["joins"]
        for cut in b["crest"]["joins"]:
            assert 0.8 < cut["rgbRMS"] / b["ordinary"] < 1.2
    native_repeats(source, player, original, output)
    print(json.dumps(compiled))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("player", type=Path)
    parser.add_argument("--source", type=Path)
    args = parser.parse_args()
    controls(args.player)
    if args.source:
        camera(args.source, args.player)
