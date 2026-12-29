"""Measure four controls and compare independently sampled native frames."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile
from time import perf_counter

import numpy as np

from convert import GRID, T, decode, expand, fit, measure, pack, render, rgba


def examples():
    # 16 horizontal phase classes, two colour curves with an asymmetric pulse.
    y, x = np.indices(GRID)
    t = np.arange(T)
    phase = (t + x.ravel()[:, None]*24) % T
    stripes = np.stack([phase % 256, (phase < 35)*245,
                        ((y.ravel()[:, None] % 2)*160 + phase//8)], axis=-1)
    yield "stripes", stripes.astype(np.uint8)
    # A thin, translating hard edge has many more possible arrival times.
    edge = (x.ravel()[:, None] - np.floor(t*GRID[1]/T)) % GRID[1] < 4
    yield "bar", np.repeat(edge[:, :, None], 3, axis=2).astype(np.uint8)*255
    cut = np.broadcast_to(np.where(t[:, None] < T//2, 20, 230), stripes.shape)
    yield "cut", cut.astype(np.uint8)
    yield "noise", np.random.default_rng(7).integers(256, size=stripes.shape, dtype=np.uint8)


def compare(player, directory, model, expected, ticks):
    (directory/"demo.qfp.gz").write_bytes(pack(*model))
    for tick in ticks:
        frame = subprocess.check_output(
            [player, "--dump", "demo", str(tick)], env={**os.environ, "PP_PACK_DIR": str(directory)})
        if frame != rgba(expand(expected[:, tick])):
            raise AssertionError(f"native pixels differ at tick {tick}")


def integration(player, traces, inject):
    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp)
        clip = directory/"loop.mkv"
        subprocess.run(["ffmpeg", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
                        "-s", "172x72", "-r", "12", "-i", "-", "-c:v", "ffv1", clip],
                       input=traces.transpose(1, 0, 2).tobytes(), check=True)
        decoded = decode(clip, 32)
        np.testing.assert_array_equal(decoded, traces)
        try:
            decode(clip, 33)
        except ValueError:
            pass
        else:
            raise AssertionError("short input accepted")
        model = fit(decoded, 2)
        if inject:
            model[1][0] ^= 1
        compare(player, directory, model, traces, [383, 0, 23, 24, 191, 192, 1])
        still = np.broadcast_to(traces[:, :1], traces.shape)
        compare(player, directory, fit(still), still, [0, 383])
        print("Lossless video, short-input rejection, native seeks and still pack passed")


def fallback_check():
    # Quantised low-amplitude motion remains a real curve when the byte-rounded
    # prediction improves on the static mean. This specifically guards against
    # a cut/fallback change that treats small changes as noise.
    t = np.arange(T)[:, None, None]
    y, x = np.indices((32, 32))
    phase = (3*y + 5*x) % 16
    pulse = np.rint(128 + 8*np.sin(2*np.pi*(t + phase)/16)).clip(0, 255).astype(np.uint8)
    pulse = np.repeat(pulse[..., None], 3, axis=-1).reshape(T, -1, 3).transpose(1, 0, 2)
    model = fit(pulse, 16)
    stats = measure(pulse, model)
    assert np.all(model[1] >= 0) and stats['rmse'] == 0, stats

    # Deliberately negative fallback control: truly static pixels remain on
    # their plate, rather than consuming curve assignments.
    still = np.broadcast_to(np.array([37, 91, 143], np.uint8), (32*32, T, 3)).copy()
    static_model = fit(still, 16)
    assert not np.any(static_model[1] >= 0), measure(still, static_model)
    return {'low_amplitude': stats, 'static_tracked': int((static_model[1] >= 0).sum())}


def timed_representation(traces, rotate):
    start = perf_counter()
    model = fit(traces, 2, rotate)
    fitted = perf_counter()
    blob = pack(*model)
    packed = perf_counter()
    stats = measure(traces, model)
    return dict(rmse=stats['rmse'], delta_rmse=stats['delta_rmse'],
                pack_bytes=len(blob), fit_seconds=round(fitted-start, 6),
                pack_seconds=round(packed-fitted, 6),
                total_seconds=round(packed-start, 6))


def compare_identical_inputs():
    """Report quality, real pack size and encode time for both fits per fixture."""
    reports = {}
    for name, traces in examples():
        fixed_stats = timed_representation(traces, False)
        rotating_stats = timed_representation(traces, True)
        if fixed_stats['pack_bytes'] <= 0 or rotating_stats['pack_bytes'] <= 0:
            raise AssertionError(f'{name}: empty representation')
        reports[name] = {'fixed': fixed_stats, 'rotating': rotating_stats}
        if name == 'stripes':
            if rotating_stats['rmse'] != 0 or fixed_stats['rmse'] == 0:
                raise AssertionError('rotating positive control changed')
        elif name == 'noise':
            # Deliberately negative control: a cyclic model should not invent
            # a large quality gain on independent random RGB values.
            if rotating_stats['rmse'] > fixed_stats['rmse'] + 1:
                raise AssertionError('rotation materially harmed noise control')
            if rotating_stats['rmse'] < 70:
                raise AssertionError('noise unexpectedly reconstructed well')
    print('identical_input_quality_size_speed', json.dumps(reports, sort_keys=True), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--player", type=Path)
    parser.add_argument("--inject", action="store_true")
    args = parser.parse_args()
    if args.inject and not args.player:
        parser.error("--inject requires --player")
    if args.player:
        integration(args.player, next(examples())[1], args.inject)
    print('fallback controls', fallback_check(), flush=True)
    compare_identical_inputs()
    for name, traces in examples():
        for rotate in [False, True]:
            model = fit(traces, 2, rotate)
            stats = measure(traces, model)
            print(name, "cyclic" if rotate else "fixed", stats, len(pack(*model)), flush=True)
            if name == "stripes":
                if rotate:
                    np.testing.assert_array_equal(render(*model), traces)
                elif stats["rmse"] == 0:
                    raise AssertionError("fixed-phase control unexpectedly exact")
            if name == "cut" and stats["wrap_mae"] != 210:
                raise AssertionError("expected visible cut at loop boundary")
            if name == "noise" and stats["gain_pct"] > 5:
                raise AssertionError("unexpected noise reconstruction")
