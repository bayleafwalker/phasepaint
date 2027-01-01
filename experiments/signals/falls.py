"""Turn a locked-off, recurring shot into a seekable LifeBlood painting."""

import argparse
import gzip
import hashlib
import json
import math
import os
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from falls_boundaries import limit_edges
from falls_braid import braid, crest
from falls_review import crossings, materialize, palette_reference, recurrence
from reel import check, validate_marks
from scipy.ndimage import gaussian_filter, maximum_filter
from scipy.spatial import cKDTree


def read(path, width, count, hz, start):
    path = path.resolve(strict=True)
    check(
        path.is_file() and 0 <= start <= 2**31,
        "expected a local file and nonnegative start in ms",
    )
    info = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height",
            "-of",
            "json",
            path,
        ]
    )
    streams = json.loads(info)["streams"]
    check(streams, "input has no picture")
    h, w = streams[0]["height"], streams[0]["width"]
    check(8 <= width <= min(1720, w), "width must fit source and player")
    height = max(1, (h * width + w // 2) // w)
    check(
        height <= 720 and 1 <= hz <= 120 and count * width * height <= 32000000,
        "sample grid too large or invalid rate",
    )
    raw = subprocess.check_output(
        [
            "ffmpeg",
            "-v",
            "error",
            "-nostdin",
            "-noautorotate",
            "-ss",
            f"{start / 1000:.3f}",
            "-i",
            path,
            "-map",
            "0:v:0",
            "-an",
            "-vf",
            f"setpts=PTS-STARTPTS,fps={hz},scale={width}:{height}:flags=area",
            "-frames:v",
            str(count),
            "-pix_fmt",
            "rgb24",
            "-f",
            "rawvideo",
            "-",
        ]
    )
    check(
        len(raw) == count * height * width * 3, "short shot, reduce search or duration"
    )
    return np.frombuffer(raw, np.uint8).reshape(count, height, width, 3)


class NoCorridor(ValueError):
    """A vertical cut cannot separate all requested currents."""


def divide(energy, tracks):
    """Minimum-cost connected seams between streams with similar motion energy."""
    h, w = energy.shape
    weights = gaussian_filter(energy, 1.3) + energy.mean() * 0.02
    cumulative = weights.sum(0).cumsum()
    limits = np.searchsorted(
        cumulative, cumulative[-1] * np.arange(1, 2 * tracks) / (2 * tracks)
    )
    regions = np.zeros((h, w), np.uint8)
    for i in range(tracks - 1):
        left, right = limits[2 * i], limits[2 * i + 2]
        if left >= right:
            raise NoCorridor("motion too concentrated, choose one stream")
        cost = weights[:, left:right].copy()
        step = np.zeros_like(cost, dtype=np.int8)
        for y in range(1, h):
            prev = np.pad(cost[y - 1], 1, constant_values=np.inf)
            options = np.stack(
                (
                    prev[1:-1],
                    prev[:-2] + energy.mean() * 0.05,
                    prev[2:] + energy.mean() * 0.05,
                )
            )
            step[y] = np.array([0, -1, 1])[options.argmin(0)]
            cost[y] += options.min(0)
        x = cost[-1].argmin()
        for y in reversed(range(h)):
            regions[y, left + x :] += 1
            x += step[y, x]
    return regions


def window(frames, lengths, available=None, regions=None):
    """Compare wrap transitions to real water motion, with recorded handles at both ends."""
    n = len(frames)
    gray = frames.mean(-1, dtype=np.float32)
    energy = gray.var(0)
    check(energy.mean() > 0, "no moving signal")
    if regions is None:
        regions = divide(energy, len(lengths))
    costs = []
    for i, size in enumerate(lengths):
        v = gray[:, regions == i]
        check(
            v.size and v.var(0).mean() > 0, "no motion in a stream, choose one stream"
        )
        baseline = np.square(np.diff(v, axis=0)).mean(1)
        typical = np.median(baseline)
        check(
            typical > 0 and baseline.max() <= 16 * typical,
            "possible cut or prolonged hold in shot",
        )
        # Match the actual successor and predecessor rather than imposing a zero-speed seam.
        last = n - max(lengths)
        entry = v[1:last]
        exit = v[size + 1 : size + last]
        score = np.square(exit - entry).mean(1) + np.square(
            v[size : size + last - 1] - v[: last - 1]
        ).mean(1)
        jump = np.square(v[size : size + last - 1] - entry).mean(1)
        costs.append((score + 2 * np.abs(jump - typical)) / typical)
    scores = np.mean(costs, axis=0)
    start = 0
    if available is not None:
        # Keep a sample for estimating a real transition on either side.
        start = max(4, max(lengths) * 3 // 4)
        scores = scores[: max(0, available - max(lengths) - start - 1)]
        check(len(scores) > start, "insufficient material for two additional passages")
    at = int(scores[start:].argmin()) + start
    return (
        at + 1,
        regions,
        {
            "first": round(float(scores[start]), 4),
            "best": round(float(scores[at]), 4),
            "candidates": len(scores) - start,
        },
    )


def palette(samples, count):
    """Deterministic, density-weighted Lloyd fit with farthest-first seeds."""
    data = samples.reshape(-1, 3)
    x = data[np.linspace(0, len(data) - 1, min(len(data), 65536), dtype=int)].astype(
        float
    )
    colors = [x.mean(0)]
    dist = np.full(len(x), np.inf)
    for _ in range(count - 1):
        dist = np.minimum(dist, np.square(x - colors[-1]).sum(1))
        if dist.max() == 0:
            break
        colors.append(x[dist.argmax()])
    c = np.stack(colors)
    for _ in range(14):
        ids = cKDTree(c).query(x)[1]
        num = np.bincount(ids, minlength=len(c))
        for k in range(3):
            sums = np.bincount(ids, weights=x[:, k], minlength=len(c))
            np.divide(sums, num, out=c[:, k], where=num > 0)
    return np.unique(c.round().astype(np.uint8), axis=0)


def paint(rgb, base, mask, colors, penalty):
    """Viterbi over each row. Returning to the base is free. Every new ink span costs penalty."""
    n, h, w, _ = rgb.shape
    if n * h * w * (len(colors) + 1) > 40000000 and h > 1:
        mid = h // 2
        pieces = []
        for part in (slice(0, mid), slice(mid, None)):
            if mask[part].any():
                pieces.append(
                    paint(rgb[:, part], base[part], mask[part], colors, penalty)
                )
            else:
                pieces.append(np.zeros(rgb[:, part].shape[:3], np.uint8))
        return np.concatenate(pieces, axis=1)
    # Restrict work to the bounding box of moving ink.
    yy, xx = np.nonzero(mask)
    check(len(xx) > 0, "nothing passes motion threshold")
    y, x = slice(yy.min(), yy.max() + 1), slice(xx.min(), xx.max() + 1)
    src = rgb[:, y, x].astype(np.float32)
    under = base[y, x].astype(np.float32)
    eligible = mask[y, x]
    inks = colors.astype(np.float32)
    k = len(inks) + 1
    cost = np.zeros((*src.shape[:2], k), np.float32)
    cost[:, :, 1:] = np.inf
    back = np.empty((*src.shape[:3], k), np.uint8)
    labels = np.zeros((n, h, w), np.uint8)
    indices = np.indices(src.shape[:2])
    for col in range(src.shape[2]):
        px = src[:, :, col]
        best = cost.argmin(-1)
        previous = cost[indices[0], indices[1], best, None].copy()
        new = previous + penalty
        back[:, :, col, 0] = best
        back[:, :, col, 1:] = np.where(
            cost[:, :, 1:] <= new, np.arange(1, k), best[..., None]
        )
        cost[:, :, 0] = np.square(px - under[:, col]).mean(-1)
        cost[:, :, 1:] = np.minimum(cost[:, :, 1:] - previous, penalty) + np.square(
            px[:, :, None] - inks
        ).mean(-1)
        cost[:, ~eligible[:, col], 1:] = np.inf
    final = cost.argmin(-1)
    for col in reversed(range(src.shape[2])):
        labels[:, y, x.start + col] = final
        final = back[indices[0], indices[1], col, final]
    return labels


def words(*v):
    return struct.pack("<" + "I" * len(v), *v)


def encode(base, layers, hz):
    h, w = base.shape[:2]
    fill = tuple(base[0, 0])

    def ink(rgb):
        return int.from_bytes(bytes(rgb) + b"\xff", "little")

    data = bytearray(b"LFB1" + words(w, h, hz, len(layers), 0, 0, ink(fill)))
    for colors, labels in layers:
        data.extend(words(len(labels), 1, 0))
    emitted = work = runs = 0

    def append(color, clock, masks):
        nonlocal work, runs, emitted
        if not masks.any():
            return
        work += int(masks.sum())
        check(work <= 64000000, "coverage exceeds native limit")
        emitted += 1
        check(emitted <= 64, "too many inks")
        data.extend(words(ink(color), clock, len(masks)))
        t, y, x = np.nonzero(np.diff(masks, axis=2, prepend=False, append=False))
        counts = np.bincount(t, minlength=len(masks))
        offsets = np.r_[0, counts.cumsum()] + len(data) // 4 + len(masks) + 1
        runs += len(x) // 2
        data.extend(offsets.astype("<u4").tobytes())
        data.extend((y * 1720 + x).astype("<u4").tobytes())
        check(len(data) <= 32 << 20, "pack exceeds native limit, shorten or downsample")

    palette0, ids = np.unique(base.reshape(-1, 3), axis=0, return_inverse=True)
    for i, color in enumerate(palette0):
        if tuple(color) != fill:
            append(color, 64, (ids == i).reshape(1, h, w))
    for clock, (colors, labels) in enumerate(layers):
        for i, color in enumerate(colors):
            append(color, clock, labels == i + 1)
    check(emitted > 0, "empty painting")
    struct.pack_into("<I", data, 20, emitted)
    blob = gzip.compress(bytes(data), compresslevel=6, mtime=0)
    return blob, {
        "bytes": len(blob),
        "decoded": len(data),
        "inks": emitted,
        "runs": runs,
    }


def render(base, layers, tick):
    out = base.copy()
    for colors, labels in layers:
        ids = labels[tick % len(labels)]
        active = ids > 0
        out[active] = colors[ids[active] - 1]
    return out


def measure(ref, out):
    def rms(a):
        return round(float(np.sqrt(np.square(a).mean(dtype=np.float64))), 3)

    src, dst = ref.astype(np.float32), out.astype(np.float32)
    change, reply = np.diff(src, axis=0), np.diff(dst, axis=0)
    return {
        "rgbRMSE": rms(dst - src),
        "changeRMSE": rms(reply - change),
        "sourceMotion": rms(change),
        "motion": rms(reply),
    }


def contrast_guard(frames, regions):
    """Preserve expected contrast across independently looping neighbours.

    For demeaned neighbours X,Y, desynchronisation removes the -2 cov(X,Y)
    term in E[(X-Y)^2]. Scale only that lost covariance in a narrow corridor.
    """
    gray = frames.mean(-1, dtype=np.float32)
    gray -= gray.mean(0)
    h, w = regions.shape
    scale = np.ones((h, w), np.float32)
    for axis in (0, 1):
        a, b = (slice(None, -1), slice(None)), (slice(1, None), slice(None))
        if axis == 1:
            a, b = a[::-1], b[::-1]
        cut = regions[a] != regions[b]
        if not cut.any():
            continue
        x, y = gray[(slice(None), *a)][:, cut], gray[(slice(None), *b)][:, cut]
        joint = np.square(x - y).sum(0)
        separate = np.square(x).sum(0) + np.square(y).sum(0)
        factor = np.sqrt(np.clip(joint / np.maximum(separate, 1), 0.08, 1))
        for edge in (a, b):
            scale[edge][cut] = np.minimum(scale[edge][cut], factor)
    loss = 1 - scale
    envelope = np.maximum.reduce(
        [loss, 0.65 * maximum_filter(loss, 3), 0.25 * maximum_filter(loss, 5)]
    )
    center = frames.mean(0, dtype=np.float32)
    return (
        (center + (frames - center) * (1 - envelope[..., None]))
        .round()
        .astype(np.uint8)
    )


def trial(
    frames,
    regions,
    lengths,
    hz,
    static,
    inks,
    threshold,
    penalty,
    marks,
    indexed256,
    guard=True,
    routes=None,
    capture=None,
    balance_edges=False,
    held=None,
    margins=None,
    individual_edges=False,
    edge_dwell=False,
    ink_weights=None,
    shared_cuts=None,
    follow=None,
    join_guard=False,
    join_treatment=None,
    seam_limit="played",
):
    mean = frames.mean(0)
    fixed = palette(mean, static)
    base = fixed[cKDTree(fixed).query(mean)[1]]
    target = contrast_guard(frames, regions) if guard else frames
    if routes is not None:
        extension = contrast_guard(capture, regions) if guard else capture
    variance = frames.var(0).mean(-1)
    moving = variance > threshold**2
    if held is not None:
        moving &= ~held
    layers = []
    seams = []
    for i, size in enumerate(lengths):
        mask = (regions == i) & moving
        check(mask.any(), "no moving signal in stream")
        colors = palette(
            frames[:size, mask], inks if ink_weights is None else inks * ink_weights[i]
        )
        path = None if routes is None else routes[i]
        route = target[:size]
        if path is not None:
            route = extension[path]
            route[:size] = target[:size]
        labels = paint(route, base, mask, colors, penalty)
        layers.append((colors, labels))
    # The strongest contrast the camera shows across a cut is the limit there.
    # It must come from every frame the painting can show. One passage alone
    # rejects the recording itself as soon as another passage plays.
    if seam_limit == "first":
        camera = frames[: min(lengths)]
    else:
        camera = (
            frames if routes is None else capture[np.unique(np.concatenate(routes))]
        )
    correction = None
    if balance_edges:
        correction = limit_edges(
            frames[: min(lengths)], regions, base, layers, margins, camera
        )
    local = None
    if individual_edges:
        check(correction is not None, "individual edges require aggregate correction")
        from falls_edges import balance_individual

        checked = crossings(frames[: min(lengths)], regions, base, layers, camera)
        for edit, actual in zip(correction, checked, strict=True):
            check(edit["final"] == actual["allPeak"], "aggregate correction mismatch")
        local = balance_individual(
            frames[: min(lengths)], regions, base, layers, held, edge_dwell, camera
        )
    if shared_cuts is not None:
        from falls_share import fit

        shared_stats = fit(
            frames[: min(lengths)],
            capture,
            routes,
            shared_cuts,
            regions,
            base,
            layers,
            held,
            follow,
            camera,
        )
    if join_guard:
        from falls_join import guard as guard_joins

        protected = held
        if follow is not None:
            protected = follow.mask == 0
            if held is not None:
                protected |= held
        joins = guard_joins(
            frames[: min(lengths)],
            capture,
            routes,
            shared_cuts,
            regions,
            base,
            layers,
            protected,
            camera,
        )
        if join_treatment:
            from falls_bank import repair

            joins[join_treatment] = repair(
                frames[: min(lengths)],
                capture,
                routes,
                shared_cuts,
                regions,
                base,
                layers,
                protected,
                join_treatment,
                camera,
            )
    for i, (colors, labels) in enumerate(layers):
        size = lengths[i]
        mask = (regions == i) & moving
        path = None if routes is None else routes[i]
        samples = np.stack(
            [render(base, [layers[i]], t)[mask] for t in range(len(labels))]
        ).astype(np.float32)
        rms = lambda v: round(float(np.sqrt(np.square(v).mean())), 3)
        comparison = frames[:size, mask] if path is None else capture[:, mask][path]
        seams.append(
            {
                "pathFidelity": measure(comparison, samples),
                "wrap": rms(samples[-1] - samples[0]),
                "crest": crest(base, labels, colors, mask, hz, path),
                "ordinary": rms(np.diff(samples, axis=0)),
            }
        )
    blob, stats = encode(base, layers, hz)
    n = min(lengths)
    out = np.stack([render(base, layers, t) for t in range(n)])
    scores = {}
    for mark in marks:
        x, y, w, h = mark["rect"]
        scores[mark["name"]] = measure(
            frames[:n, y : y + h, x : x + w], out[:, y : y + h, x : x + w]
        )
    stats.update(measure(frames[:n], out))
    stats.update(
        static=static,
        inksPerStream=inks if ink_weights is None else [inks * w for w in ink_weights],
        threshold=threshold,
        runCost=penalty,
        seams=seams,
        marks=scores,
    )
    owners, motions = materialize(base, layers)
    actual = np.unique(
        np.concatenate(
            [
                base.reshape(-1, 3),
                *[c[np.unique(ids[ids > 0]) - 1] for c, ids in layers],
            ]
        ),
        axis=0,
    )
    quantized = palette_reference(frames[:n], actual)
    stats.update(
        colors=len(actual),
        paletteOnly=measure(frames[:n], quantized),
        versusIndexed=measure(quantized, out),
        versusIndexed256=measure(indexed256, out),
        staticPixels=int((owners == -1).sum()),
        interfaces=crossings(frames[:n], regions, base, layers, camera),
        recurrence=recurrence(motions, hz),
    )
    if shared_cuts is not None:
        stats["sharedEdges"] = shared_stats
    if join_guard:
        stats["joinGuard"] = joins
    if local is not None:
        stats["individualEdges"] = local
    if correction is not None:
        stats["edgeEdits"] = correction
        for edit, after in zip(correction, stats["interfaces"], strict=True):
            if local is not None:
                edit["beforeIndividual"] = edit["final"]
                edit["final"] = after["allPeak"]
            else:
                check(
                    edit["final"] == after["allPeak"], "aggregate correction mismatch"
                )
            check(
                edit["final"] <= edit["initial"],
                "boundary peak failed independent check",
            )
    for mark in marks:
        x, y, w, h = mark["rect"]
        crop = np.s_[:, y : y + h, x : x + w]
        scores[mark["name"]]["versusIndexed"] = measure(quantized[crop], out[crop])
    return blob, stats, base, layers


def verify(player, blob, base, layers):
    with tempfile.TemporaryDirectory() as work:
        (Path(work) / "demo.qfp.gz").write_bytes(blob)
        env = dict(os.environ, PP_PACK_DIR=work, PP_EVENT_LOG="")
        count = max(len(ids) for _, ids in layers) + 2
        stream = subprocess.check_output(
            [player, "--crop-stream", "demo", str(count)], env=env
        )
        width = base.shape[0] * base.shape[1] * 4
        check(len(stream) == count * width, "short native stream")

        def check_pose(pixels, tick):
            expected = np.full((*base.shape[:2], 4), 255, np.uint8)
            expected[:, :, :3] = render(base, layers, tick)
            check(expected.tobytes() == pixels, f"Blood mismatch at {tick}")

        for i in range(count):
            check_pose(stream[i * width : (i + 1) * width], i)
        cycle = math.lcm(*(len(ids) for _, ids in layers))
        for tick in (cycle - 1, cycle, 10**15 + 19):
            phases = [
                v for _, ids in layers for v in (str(tick % len(ids)), str(len(ids)))
            ]
            check_pose(
                subprocess.check_output(
                    [player, "--draw-phases", "demo", *phases], env=env
                ),
                tick,
            )
        return count + 3


def profiles(count):
    # The fill supplies one extra colour beyond the 64-layer budget.
    colors = 35 // count
    constant = 65 - count * colors
    return {
        "faithful": (constant, colors, 4, 0),
        "balanced": (constant, colors, 5, 150),
        "spare": (constant, colors, 9, 500),
    }


def compile_shot(
    path,
    output,
    player,
    *,
    width=320,
    hz=12,
    start=0,
    frames=32,
    streams=3,
    search=62,
    selected="balanced",
    marks=None,
    raw_cuts=False,
    braid_samples=None,
    balance_edges=False,
    transport="lfb1",
    maps=None,
    save_maps=False,
    anchors=None,
    only_selected=False,
    margins=None,
    individual_edges=False,
    edge_dwell=False,
    share_paths=None,
    contact_paths=None,
    fit_shared=False,
    follow_detail=None,
    detail_mask=None,
    crest_paths=False,
    join_guard=False,
    join_treatment=None,
    seam_limit="played",
):
    check(seam_limit in ("played", "first"), "unknown seam limit")
    check(
        join_treatment is None
        or (join_guard and join_treatment in ("retime", "relight", "feather")),
        "--join-treatment needs --join-guard and retime, relight or feather",
    )
    check(
        not join_guard or (fit_shared and edge_dwell),
        "--join-guard needs --fit-shared and --edge-dwell",
    )
    check(
        not crest_paths or follow_detail is not None,
        "--crest-paths needs --follow-detail",
    )
    check(not output.exists(), "output directory already exists")
    check(share_paths is None or contact_paths is None, "choose one path assignment")
    check(
        follow_detail is None
        or (type(follow_detail) is int and 1 <= follow_detail <= 100 and fit_shared),
        "--follow-detail needs --fit-shared and strength 1..100",
    )
    check(
        detail_mask is None or follow_detail is not None,
        "--detail-mask requires --follow-detail",
    )
    linking = share_paths is not None or contact_paths is not None
    check(
        not fit_shared or linking,
        "--fit-shared requires --share-paths or --contact-paths",
    )
    check(
        not linking or (braid_samples is not None and streams > 1),
        "shared paths need multiple regions and --braid-samples",
    )
    check(not (maps and anchors), "choose anchors or finished maps")
    check(transport in ("lfb1", "lfd1", "small", "trim"), "unsupported transport")
    if transport != "lfb1":
        root = Path(__file__).resolve().parents[2]
        sys.path.insert(0, str(root / "blood-native/transport"))
        from lfd import convert
        from trim import pack
    check(
        1 <= streams <= 5 and 8 <= frames <= 380 and 1 <= search <= 1024,
        "invalid stream count, poses or search length",
    )
    check(selected in profiles(streams), "unknown profile")
    check(
        not edge_dwell or (individual_edges and hz == 12),
        "--edge-dwell requires --individual-edges at 12 Hz",
    )
    check(
        not individual_edges or (balance_edges and streams > 1),
        "--individual-edges requires multiple streams and --balance-edges",
    )
    if margins is not None:
        check(
            balance_edges
            and streams > 1
            and len(margins) == streams - 1
            and all(type(m) is int and 0 <= m <= 25 for m in margins),
            "use --balance-edges with one margin of 0..25 percent per boundary",
        )
    periods = [frames + i - streams // 2 for i in range(streams)]
    count = max(periods) + search + 1
    if braid_samples is not None:
        check(
            count <= braid_samples <= 384 and max(periods) <= 150,
            "invalid braid sample count",
        )
    clip = read(path, width, braid_samples or count, hz, start)
    height = clip.shape[1]
    if marks:
        check(marks.stat().st_size <= 65536, "landmarks too large")
        marks = validate_marks(json.loads(marks.read_text()), width, height)
    regions = held = None
    files = {}
    if maps is not None or save_maps or anchors is not None or linking:
        from falls_maps import prepare

        try:
            initial = divide(clip[:count].mean(-1, dtype=np.float32).var(0), streams)
        except NoCorridor:
            # Painted ownership can remain viable when no vertical split exists.
            if anchors is None and maps is None:
                raise
            initial = None
        if anchors is not None:
            from falls_anchors import segment

            regions, strokes, anchor_report = segment(clip[:count], anchors, streams)
            regions, held, files, edits = prepare(
                clip, count, hz, initial, streams, None, proposal=regions
            )
            files["anchors.png"] = strokes
            edits["digests"]["anchors.png"] = hashlib.sha256(strokes).hexdigest()
            edits["anchors"] = anchor_report
        else:
            regions, held, files, edits = prepare(
                clip, count, hz, initial, streams, maps
            )
    at, regions, seam = window(clip[:count], periods, braid_samples, regions)
    samples = clip[at : at + max(periods)]
    report = {
        "width": width,
        "height": height,
        "hz": hz,
        "startMs": start,
        "startSample": at,
        "periods": periods,
        "loopTicks": math.lcm(*periods),
        "search": seam,
        "selected": selected,
        "guard": not raw_cuts,
        "transport": transport,
        "balanceEdges": balance_edges,
        "seamLimit": seam_limit,
        "trials": {},
        "sha256": hashlib.sha256(samples.tobytes()).hexdigest(),
    }
    paths = None
    if braid_samples is not None:
        paths, spans = braid(clip, regions, at, periods)
        report.update(
            primary=periods,
            periods=list(map(len, paths)),
            passages=spans,
            braidSamples=braid_samples,
            captureSHA256=hashlib.sha256(clip.tobytes()).hexdigest(),
            loopTicks=math.lcm(*map(len, paths)),
        )
    ink_weights = None
    shared_cuts = regions if fit_shared else None
    if contact_paths is not None:
        from falls_contact import assign

        regions = assign(contact_paths, regions, streams, report, files)
    if share_paths is not None:
        from falls_share import merge

        regions, periods, paths, ink_weights, margins = merge(
            share_paths, regions, periods, paths, report, margins
        )
        report["loopTicks"] = math.lcm(*report["periods"])
        files["paths.json"] = (
            json.dumps(
                {
                    "version": 1,
                    "paths": [
                        report["sharedPaths"]["leaders"][i - 1]
                        for i in report["sharedPaths"]["regionClocks"]
                    ],
                }
            )
            + "\n"
        ).encode()
    follow = None
    if follow_detail is not None:
        from falls_follow import Follow

        follow = Follow(follow_detail, detail_mask, regions.shape, files)
        follow.crest_paths = crest_paths
        report["followDetail"] = {
            **({"crestPaths": True} if crest_paths else {}),
            "strength": follow_detail,
            "maskSHA256": hashlib.sha256(files["detail-mask.png"]).hexdigest(),
        }
    reference = samples[: min(periods)]
    inks256 = palette(reference, 256)
    indexed256 = palette_reference(reference, inks256)
    report["indexed256"] = dict(colors=len(inks256), **measure(reference, indexed256))
    for name, args in profiles(streams).items():
        if only_selected and name != selected:
            continue
        blob, stats, base, layers = trial(
            samples,
            regions,
            periods,
            hz,
            *args,
            marks or [],
            indexed256,
            guard=not raw_cuts,
            routes=paths,
            capture=clip,
            balance_edges=balance_edges,
            held=held,
            margins=margins,
            individual_edges=individual_edges,
            edge_dwell=edge_dwell,
            ink_weights=ink_weights,
            shared_cuts=shared_cuts,
            follow=follow,
            join_guard=join_guard,
            join_treatment=join_treatment,
            seam_limit=seam_limit,
        )
        if transport != "lfb1":
            stats["lfbBytes"] = len(blob)
            if transport == "trim":
                blob = pack(blob)
            else:
                blob = convert(blob, "small" if transport == "small" else "pack")
            stats["encoding"] = gzip.decompress(blob)[:4].decode()
            stats["bytes"] = len(blob)
        stats["nativeChecks"] = verify(player, blob, base, layers)
        report["trials"][name] = stats
        if name == selected:
            if follow is not None:
                follow.save(files)
            chosen = blob
    report["packSHA256"] = hashlib.sha256(chosen).hexdigest()
    output.mkdir()
    if margins is not None:
        report["edgeMarginsPercent"] = margins
    if files:
        report["maps"] = edits
        for name, data in files.items():
            (output / name).write_bytes(data)
    (output / "demo.qfp.gz").write_bytes(chosen)
    (output / "report.json").write_text(
        json.dumps(report, indent=2, allow_nan=False) + "\n"
    )
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--player", type=Path, required=True)
    parser.add_argument("--marks", type=Path)
    parser.add_argument(
        "--anchors", type=Path, help="sparse current strokes as JSON or PNG"
    )
    parser.add_argument(
        "--maps", type=Path, help="directory with edited ownership and hold PNGs"
    )
    parser.add_argument(
        "--save-maps", action="store_true", help="write editable maps beside the pack"
    )
    parser.add_argument(
        "--start", type=int, default=0, help="decode start in milliseconds"
    )
    parser.add_argument(
        "--seam-limit",
        choices=("played", "first"),
        default="played",
        help="camera frames that set the contrast allowed at a cut: all that can play, or the first passage as in earlier editions",
    )
    parser.add_argument(
        "--join-treatment",
        choices=("retime", "relight", "feather"),
        help="repair adjacent severe sides by changing timing or light",
    )
    parser.add_argument(
        "--join-guard",
        action="store_true",
        help="reduce severe contrast on both shared and independent clock cuts",
    )
    parser.add_argument(
        "--crest-paths",
        action="store_true",
        help="carry highlights beyond fitted contacts",
    )
    parser.add_argument(
        "--follow-detail",
        type=int,
        help="follow moving detail across shared contacts, strength 1..100",
    )
    parser.add_argument(
        "--detail-mask",
        type=Path,
        help="8-bit grayscale PNG controlling local tracking strength",
    )
    parser.add_argument(
        "--fit-shared",
        action="store_true",
        help="fit synchronous boundary pairs on the selected shared motion path",
    )
    parser.add_argument(
        "--contact-paths",
        type=Path,
        help="JSON shared contact strips that leave each original clock running",
    )
    parser.add_argument(
        "--share-paths",
        type=Path,
        help="JSON region links for shared motion paths and ink budgets",
    )
    parser.add_argument("--width", type=int, default=320)
    parser.add_argument("--hz", type=int, default=12)
    parser.add_argument(
        "--frames", type=int, default=32, help="central length in samples"
    )
    parser.add_argument("--streams", type=int, default=3)
    parser.add_argument("--search", type=int, default=62, help="candidate starts")
    parser.add_argument(
        "--raw-cuts", action="store_true", help="disable covariance compensation"
    )
    parser.add_argument(
        "--braid-samples",
        type=int,
        help="extend each current with two distinct captured passages from this many source samples",
    )
    parser.add_argument(
        "--balance-edges",
        action="store_true",
        help="limit exceptional contrast across independent currents",
    )
    parser.add_argument(
        "--individual-edges",
        action="store_true",
        help="reduce individual daylight peaks after --balance-edges",
    )
    parser.add_argument(
        "--edge-dwell",
        action="store_true",
        help="weight persistent boundary excess under a two-minute River hours day at 12 Hz",
    )
    parser.add_argument(
        "--transport", choices=["lfb1", "lfd1", "small", "trim"], default="lfb1"
    )
    parser.add_argument(
        "--margins",
        nargs="+",
        type=int,
        help="percent of RMS contrast to reserve per join",
    )
    parser.add_argument(
        "--only-selected",
        action="store_true",
        help="skip comparisons when rebuilding a chosen profile",
    )
    parser.add_argument("--selected", choices=list(profiles(1)), default="balanced")
    try:
        print(json.dumps(compile_shot(**vars(parser.parse_args()))))
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        parser.error(str(exc))
