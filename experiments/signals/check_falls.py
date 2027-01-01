"""Small independent controls, plus an optional locally supplied waterfall."""

import argparse
import gzip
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
from falls_boundaries import limit_edges
from falls_braid import braid, crest
from falls_review import (
    crossings,
    interfaces,
    materialize,
    palette_reference,
    recurrence,
)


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
    # Two equal-period clocks agree perfectly under playback and split
    # completely when independently scrubbed. Check every off-schedule pair.
    white = np.full((1, 3), 255, np.uint8)
    left, right = np.zeros((3, 2, 4), np.uint8), np.zeros((3, 2, 4), np.uint8)
    left[1, :, :2], right[1, :, 2:] = 1, 1
    synced = [(white, left), (white, right)]
    reference = np.stack([render(base, synced, t) for t in range(2)])
    before = crossings(reference, regions, base, synced)[0]
    assert (
        before["peak"] == 0
        and before["allPeak"] == 255
        and before["aboveSourcePeak"] == 4
    )
    limit_edges(reference, regions, base, synced)
    assert crossings(reference, regions, base, synced)[0]["allPeak"] == 0
    assert left[1, :, 0].all() and right[1, :, 3].all()
    # The camera shows this contrast later in the passage, so it is allowed.
    left[1, :, :2], right[1, :, 2:] = 1, 1
    later = np.concatenate([reference, reference[:1]])
    later[2, :, 2:] = 255
    allowed = limit_edges(reference, regions, base, synced, camera=later)[0]
    assert allowed["edits"] == 0 and allowed["final"] == 255
    after = crossings(reference, regions, base, synced, later)[0]
    assert after["aboveSourcePeak"] == 0
    # Frozen inks deliberately cannot repair this edge. The report must
    # carry the residual discrepancy instead of implying a certificate.
    fixed = base.copy()
    fixed[:, 2:] = 255
    left.fill(0)
    right.fill(0)
    unresolved = limit_edges(reference, regions, fixed, synced)[0]
    assert unresolved["final"] == 255 and unresolved["edits"] == 0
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
        rejects(
            lambda: compile_shot(source, output, player, transport="bogus"),
            "unsupported transport",
        )
        for margins in ([-1, 0], [0, 26], [4], [0.2, 0]):
            rejects(
                lambda: compile_shot(
                    source, output, player, balance_edges=True, margins=margins
                ),
                "one margin",
            )
        assert not output.exists()
        report = compile_shot(source, output, player, width=16, frames=12, search=8)
        assert all(t["nativeChecks"] == 18 for t in report["trials"].values())
        for transport in ("lfd1", "small"):
            directory = Path(work) / transport
            result = compile_shot(
                source,
                directory,
                player,
                width=16,
                frames=12,
                search=8,
                balance_edges=True,
                transport=transport,
                margins=[3, 5],
            )
            with gzip.open(directory / "demo.qfp.gz", "rb") as f:
                magic = f.read(4).decode()
            assert result["trials"]["balanced"]["encoding"] == magic
            assert transport == "small" or magic == "LFD1"
        rejects(lambda: compile_shot(source, output, player), "already exists")
        edit_maps(source, player, Path(work), report)
    print(
        "Synthetic film, span optimum, palette, timing, crossings, seam guard, Blood and failure controls passed."
    )


def edit_maps(source, player, work, reference):
    from PIL import Image

    def build(name, **kwargs):
        return compile_shot(
            source, work / name, player, width=16, frames=12, search=8, **kwargs
        )

    maps = work / "maps"
    assert build("maps", save_maps=True)["packSHA256"] == reference["packSHA256"]
    assert build("again", maps=maps)["packSHA256"] == reference["packSHA256"]
    png = maps / "owners.png"
    owners = np.array(Image.open(png))
    y, x = np.argwhere((owners[:, :-1] != owners[:, 1:]).any(-1))[0]
    owners[y, x] = owners[y, x + 1]
    Image.fromarray(owners).save(png)
    mask = np.zeros((8, 16), dtype=np.uint8)
    mask[3:5, 6:10] = 255
    Image.fromarray(mask).save(maps / "hold.png")
    result = build("edited", maps=maps, balance_edges=True, transport="small")
    assert result["maps"]["changedOwners"] == 1 and result["maps"]["held"] == 8

    def held(folder):
        data = subprocess.check_output(
            [player, "--crop-stream", "demo", "64"],
            env=dict(os.environ, PP_PACK_DIR=str(work / folder), PP_EVENT_LOG=""),
        )
        return np.frombuffer(data, np.uint8).reshape(64, 8, 16, 4)[:, mask > 0]

    assert np.diff(held("maps"), axis=0).any()
    assert not np.diff(held("edited"), axis=0).any()
    rejects(lambda: build("bad", maps=maps, hz=11), "another shot")
    mask[0, 0] = 128
    Image.fromarray(mask).save(maps / "hold.png")
    rejects(lambda: build("bad", maps=maps), "black or white")
    owners[0, 0] = 0
    Image.fromarray(owners).save(png)
    rejects(lambda: build("bad", maps=maps), "ownership colour")
    assert not (work / "bad").exists()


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
    clip = read(source, 320, 114, 12, 0)[at : at + 47]
    indexed = palette_reference(clip, palette(clip, 256))
    actual = np.frombuffer(raw, np.uint8).reshape(47, 180, 320, 4)[..., :3]
    for ref, key in [(clip, None), (indexed, "versusIndexed256")]:
        stats = report["trials"]["balanced"]
        if key:
            stats = stats[key]
        error = actual.astype(np.float64) - ref
        assert round(float(np.sqrt(np.mean(error**2))), 3) == stats["rgbRMSE"]
        assert (
            round(float(np.sqrt(np.mean(np.diff(error, axis=0) ** 2))), 3)
            == stats["changeRMSE"]
        )


def verify_edges(source, player, original, balanced, report):
    """Check all independent worst poses and motion outside the edited seam in Blood."""
    periods = report["periods"]
    clip = read(source, 320, 114, 12, 0)
    at, regions, _ = window(clip, [47, 48, 49, 50, 51])
    source_frames = clip[at : at + 47]
    borders = list(interfaces(source_frames, regions))
    free = np.ones(180 * 320, bool)
    for i, j, p, q in borders:
        free[p] = False
        free[q] = False

    def native(folder, *arguments):
        return subprocess.check_output(
            [player, *arguments],
            env=dict(os.environ, PP_PACK_DIR=str(folder), PP_EVENT_LOG=""),
        )

    def sequence(folder):
        raw = native(folder, "--crop-stream", "demo", str(max(periods)))
        return np.frombuffer(raw, np.uint8).reshape(max(periods), -1, 4)

    previous = sequence(original)
    revised = sequence(balanced)
    assert np.array_equal(previous[:, free], revised[:, free])
    assert not np.array_equal(previous, revised)
    stats = report["trials"]["balanced"]
    for (i, j, p, q), edge in zip(borders, stats["interfaces"], strict=True):
        assert (
            edge["allPairs"] == periods[i] * periods[j] and edge["aboveSourcePeak"] == 0
        )
        poses = [0] * len(periods)
        poses[i], poses[j] = edge["allPeakPoses"]
        query = [str(n) for pair in zip(poses, periods, strict=True) for n in pair]
        pixels = np.frombuffer(
            native(balanced, "--draw-phases", "demo", *query), np.uint8
        ).reshape(-1, 4)
        delta = pixels[p, :3].astype(float) - pixels[q, :3]
        assert round(float(np.sqrt(np.mean(delta**2))), 3) == edge["allPeak"]
    print("All independent peaks and the unedited area match native Blood.")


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
    balanced = output.parent / "balanced"
    report = compile_shot(
        source,
        balanced,
        player,
        streams=5,
        frames=49,
        braid_samples=152,
        marks=Path(__file__).with_name("waterfall.json"),
        balance_edges=True,
        transport="small",
    )
    check_indexed(source, capture(balanced), report)
    verify_edges(source, player, output, balanced, report)
    print(json.dumps(report))
    print(json.dumps(compiled))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("player", type=Path)
    parser.add_argument("--source", type=Path)
    args = parser.parse_args()
    controls(args.player)
    if args.source:
        camera(args.source, args.player)
