"""Offline demo review. Coordinates are always in the original painting."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
W, H = 1720, 720
BOX = (1441, 80, 1501, 111)
POINTS = [(1446, 93), (1460, 93), (1480, 93), (1494, 93)]
TICKS = [0, 12, 24, 36, 48, 60, 72, 84, 96, 383]
CROPS = {'lantern': (1392, 0), 'foam': (500, 528), 'arch': (164, 232)}
SIDE = 192


def finding(kind, target, action, repair, pixels=None, first_xy=None, tick=None):
    """Build a stable diagnostic plus an actionable, typed repair hint."""
    result = dict(kind=kind, target=target, action=action,
                  repair=dict(kind=repair, target=target))
    if pixels is not None:
        result['pixels'] = int(pixels)
    if first_xy is not None:
        result['first_xy'] = [int(first_xy[0]), int(first_xy[1])]
        result['repair']['at_xy'] = list(result['first_xy'])
    if tick is not None:
        result['tick'] = int(tick)
        result['repair']['at_tick'] = int(tick)
    return result


def connected(rgb, box, points, tolerance, proposal=None):
    """Four-connected seed fills with size-bounded proposal snapping."""
    l, t, r, b = box
    if not (0 <= l < r <= W and 0 <= t < b <= H and 0 <= tolerance <= 255):
        raise ValueError('invalid box or tolerance')
    crop = rgb[t:b, l:r].astype(np.int16)
    mask = np.zeros((H, W), bool)
    seeded = []
    for x, y in points:
        if not (l <= x < r and t <= y < b):
            raise ValueError('point outside box')
        near = np.max(np.abs(crop - rgb[y, x]), axis=2) <= tolerance
        labels, _ = ndimage.label(near)
        seed = labels[y-t, x-l]
        selected = labels == seed
        seeded.append((labels, seed, selected))
        mask[t:b, l:r] |= selected
    if proposal is not None and seeded:
        largest_seed = max(int(selected.sum()) for _, _, selected in seeded)
        # A broad proposal can cover most of a huge background region. Keep
        # disconnected snap additions comparable to the hand-seeded material.
        max_component = max(2048, 4 * largest_seed)
        for labels, seed, _ in seeded:
            hits = np.bincount(labels[proposal[t:b, l:r]], minlength=labels.max()+1)
            sizes = np.bincount(labels.ravel())
            extra = (hits * 2 > sizes) & (sizes <= max_component)
            extra[0] = False
            extra[seed] = True
            mask[t:b, l:r] |= extra[labels]
    return mask


def export(mask, file):
    Image.fromarray(mask.astype(np.uint8)*255).save(file)


def track_regions(mask, observed=None):
    """Label four-connected mask regions and summarize their motion coverage."""
    labels, count = ndimage.label(mask, structure=np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]]))
    regions = []
    for region_id in range(1, count + 1):
        ys, xs = np.nonzero(labels == region_id)
        region = dict(id=region_id, pixels=int(len(xs)),
                      bounds_xyxy=[int(xs.min()), int(ys.min()), int(xs.max()+1), int(ys.max()+1)])
        if observed is not None:
            overlap = int(np.count_nonzero((labels == region_id) & observed))
            region.update(observed_pixels=overlap,
                          mask_coverage=float(overlap / len(xs)))
        regions.append(region)
    return labels, regions


def edited(path):
    with Image.open(path) as im:
        if im.mode != 'L' or im.size != (W, H):
            raise ValueError('expected 1720x720 grayscale edit')
        a = np.array(im)
    if not np.isin(a, [0, 255]).all() or not a.any():
        raise ValueError('edit must be a nonempty binary mask')
    return a == 255


def frames(player):
    for tick in TICKS:
        rgba = subprocess.check_output([str(player.resolve()), '--dump', 'demo', str(tick)], timeout=15)
        if len(rgba) != W*H*4:
            raise ValueError(f'incomplete native frame {tick}')
        data = np.frombuffer(rgba, np.uint8).reshape(H, W, 4)
        if np.any(data[:, :, 3] != 255):
            raise ValueError(f'nonopaque native frame {tick}')
        yield data[:, :, :3].copy()


def cycle_audit(rgb, player, mask, inject_fault=False):
    """Audit all native ticks while retaining only the union and sample frames."""
    frame_bytes = W * H * 4
    process = subprocess.Popen([str(player.resolve()), '--stream', 'demo'],
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    first = None
    observed = np.zeros((H, W), bool)
    unexpected = np.zeros_like(observed)
    missing = np.zeros_like(observed)
    pinned = np.zeros_like(observed)
    repeat_lantern = np.zeros_like(observed)
    repeat_sea = np.zeros_like(observed)
    sampled = {}
    schedule_error = None
    unexpected_tick = None
    surf_moves = False
    count = 0
    try:
        while True:
            raw = process.stdout.read(frame_bytes)
            if not raw:
                break
            if len(raw) != frame_bytes or count >= 384:
                raise ValueError(f'incomplete or excessive native cycle at tick {count}')
            rgba = np.frombuffer(raw, np.uint8).reshape(H, W, 4)
            if np.any(rgba[:, :, 3] != 255):
                raise ValueError(f'nonopaque native frame {count}')
            frame = rgba[:, :, :3]
            if inject_fault and count == 200:
                frame = frame.copy()
                # Keep the fault inside the authored lantern bounds. Rolling
                # the whole upper-right quadrant also moved unrelated sky and
                # plate pixels, making the resulting finding noisy.
                l, t, r, b = BOX
                frame[t:b, l:r] = np.roll(frame[t:b, l:r], -1, axis=1)
            if first is None:
                first = frame.copy()
            changed = np.any(frame != rgb, axis=2)
            eligible = np.zeros((H, W), bool)
            eligible[:210, 1390:] = True
            glass = changed & eligible
            if unexpected_tick is None and np.any(glass & ~mask):
                unexpected_tick = count
            observed |= glass
            unexpected |= glass & ~mask
            pinned[82:107, 1469:1472] |= changed[82:107, 1469:1472]
            if count % 96 == 0:
                repeat_lantern[:210, 1390:] |= np.any(
                    frame[:210, 1390:] != first[:210, 1390:], axis=2)
                repeat_sea[358:] |= np.any(frame[358:] != first[358:], axis=2)
            if np.any(changed[528:, 500:692]):
                surf_moves = True
            for x, y in POINTS:
                phase = np.floor((1499-x)/11)/16 + (count % 96)/96
                gain = ((1+np.cos(2*np.pi*phase))/2)**4
                expected = int(np.clip(np.rint(124+168*gain), 0, 255))
                if frame[y, x, 0] != expected and schedule_error is None:
                    schedule_error = (x, y, count)
            if count in TICKS:
                sampled[count] = frame.copy()
            count += 1
    finally:
        process.stdout.close()
    stderr = process.stderr.read()
    process.stderr.close()
    code = process.wait()
    if code != 0:
        raise ValueError(f'native full-cycle stream failed ({code}): {stderr.decode(errors="replace")[-500:]}')
    if count != 384:
        raise ValueError(f'incomplete native cycle: got {count} of 384 frames')
    missing = mask & ~observed
    findings = []
    def report(bad, kind, target, instruction, repair, tick=None):
        if bad.any():
            y, x = np.argwhere(bad)[0]
            findings.append(finding(kind, target, instruction, repair,
                                    pixels=bad.sum(), first_xy=(x, y), tick=tick))
    report(unexpected, 'motion_outside_mask', 'lighthouse',
           'Inspect the mask and animation in the lighthouse crop.',
           'compare_mask_with_animation', unexpected_tick)
    report(missing, 'mask_without_motion', 'lighthouse',
           'Remove still pixels from the motion mask or restore their clock.',
           'remove_still_mask_pixels')
    report(pinned, 'pinned_material_changed', 'central_mullion',
           'Restore the central mullion to source paint.', 'restore_source_pixels')
    report(repeat_lantern, 'cycle_mismatch', 'lighthouse',
           'Check the 96-tick lantern repeat across the full cycle.', 'check_cycle_period')
    report(repeat_sea, 'cycle_mismatch', 'sea',
           'Check the 96-tick sea repeat across the full cycle.', 'check_cycle_period')
    if schedule_error:
        x, y, tick = schedule_error
        findings.append(finding('pane_schedule_mismatch', 'lantern_pane',
                                'Check glass phase and direction at this pane.',
                                'check_pane_phase', first_xy=(x, y), tick=tick))
    if not surf_moves:
        findings.append(finding('missing_motion', 'surf', 'Restore the frozen surf clock.',
                                'restore_region_clock', first_xy=(500, 528)))
    return observed, findings, np.stack([sampled[t] for t in TICKS])


def audit(rgb, video, mask):
    changed = np.any(video != video[0], axis=(0, 3))
    # No clouds east of x=1390. Only the four glass panes may change here.
    eligible = np.zeros_like(mask)
    eligible[:210, 1390:] = True
    glass = changed & eligible
    findings = []
    def report(bad, kind, target, instruction, repair):
        if bad.any():
            y, x = np.argwhere(bad)[0]
            findings.append(finding(kind, target, instruction, repair,
                                    pixels=bad.sum(), first_xy=(x, y)))
    report(glass & ~mask, 'motion_outside_mask', 'lighthouse',
           'Inspect the mask and animation in the lighthouse crop.', 'compare_mask_with_animation')
    report(mask & ~changed, 'mask_without_motion', 'lighthouse',
           'Remove still pixels from the motion mask or restore their clock.', 'remove_still_mask_pixels')
    pinned = np.zeros_like(mask)
    pinned[82:107, 1469:1472] = True
    report(pinned & np.any(video != rgb, axis=(0, 3)), 'pinned_material_changed', 'central_mullion',
           'Restore the central mullion to source paint.', 'restore_source_pixels')
    # A clock can repeat perfectly and still run backwards. The four
    # centre pixels have an independently computable palette schedule.
    for x, y in POINTS:
        phase = np.floor((1499-x)/11)/16 + np.asarray(TICKS)/96
        gain = ((1+np.cos(2*np.pi*phase))/2)**4
        expected = np.clip(np.rint(124+168*gain), 0, 255)
        wrong = np.nonzero(video[:, y, x, 0] != expected)[0]
        if len(wrong):
            findings.append(finding('pane_schedule_mismatch', 'lantern_pane',
                                    'Check glass phase and direction at this pane.',
                                    'check_pane_phase', first_xy=(x, y), tick=TICKS[wrong[0]]))
    repeat = np.any(video[0] != video[TICKS.index(96)], axis=2)
    report(repeat & eligible, 'cycle_mismatch', 'lighthouse',
           'Check the 96-tick lantern repeat.', 'check_cycle_period')
    report(repeat & (np.arange(H)[:, None] >= 358), 'cycle_mismatch', 'sea',
           'Check the 96-tick sea repeat.', 'check_cycle_period')
    if not changed[528:, 500:692].any():
        findings.append(finding('missing_motion', 'surf', 'Restore the frozen surf clock.',
                                'restore_region_clock', first_xy=(500, 528)))
    return glass, findings


def crops(video, out):
    result = {}
    contact = Image.new('RGB', (SIDE*len(TICKS), (SIDE+24)*len(CROPS)))
    draw = ImageDraw.Draw(contact)
    for row, (name, (x, y)) in enumerate(CROPS.items()):
        data = video[:, y:y+SIDE, x:x+SIDE].copy()
        result[name] = data
        for i, t in enumerate(TICKS):
            pos = (i*SIDE, row*(SIDE+24))
            contact.paste(Image.fromarray(data[i]), pos)
            draw.text((pos[0]+4, pos[1]+4+SIDE), f'{name}  t={t}', fill='white')
    contact.save(out/'contact.png')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--player', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--models', type=Path)
    parser.add_argument('--mask-only', action='store_true')
    parser.add_argument('--box', type=int, nargs=4, default=BOX)
    parser.add_argument('--point', type=int, nargs=2, action='append')
    parser.add_argument('--tolerance', type=int, default=60)
    parser.add_argument('--edit', type=Path)
    parser.add_argument('--inject-fault', action='store_true')
    args = parser.parse_args()
    if not args.player and not args.mask_only:
        parser.error('provide --player or --mask-only')
    rgb = np.array(Image.open(ROOT/'demo.png').convert('RGB'))
    out = args.out
    points = args.point or POINTS
    mask = connected(rgb, args.box, points, args.tolerance)
    out.mkdir(parents=True, exist_ok=True)
    report = dict(box=args.box, points=points, tolerance=args.tolerance,
                  plate_sha256=hashlib.sha256((ROOT/'demo.png').read_bytes()).hexdigest())
    variants = {'connected': mask}
    if args.models:
        from inference import verify, segment, diagnostics
        verify(args.models, args.mask_only)
        proposal, confidence = segment(args.models, rgb, args.box, points)
        report['sam2_predicted_iou'] = confidence
        mask = connected(rgb, args.box, points, args.tolerance, proposal)
        variants.update(sam2=proposal, snapped=mask)
    if args.edit:
        mask = edited(args.edit)
    variants['mask'] = mask
    for name, selection in variants.items():
        export(selection, out/(name+'.png'))
    labels, regions = track_regions(mask)
    Image.fromarray(labels.astype(np.uint16)).save(out/'region_labels.png')
    report['regions'] = regions
    if args.models:
        # A proposed region can rescue unseeded panes. Quantify that
        # separately from previewing the hand-seeded selection.
        single = connected(rgb, args.box, points[:1], args.tolerance)
        guided = connected(rgb, args.box, points[:1], args.tolerance, proposal)
        report['one_fill_seed_with_same_sam_prompt'] = dict(
            without_proposal=int(single.sum()), with_proposal=int(guided.sum()))
    report['areas'] = {k:int(v.sum()) for k,v in variants.items()}
    if not args.mask_only:
        cycle_glass, cycle_findings, video = cycle_audit(rgb, args.player, mask, args.inject_fault)
        if args.inject_fault:
            video[2, 90, 1470] ^= 255
            video[:, 528:, 500:692] = video[0, 528:, 500:692]
        sampled_glass, findings = audit(rgb, video, mask)
        findings.extend(cycle_findings)
        _, report['regions'] = track_regions(mask, cycle_glass)
        export(cycle_glass, out/'observed.png')
        report.update(diagnostic_schema='studio-diagnostics/v1', ticks=TICKS, full_cycle_ticks=384,
                      findings=findings, injected=args.inject_fault,
                      sampled_rgb_sha256=hashlib.sha256(video).hexdigest(),
                      crops_xy=CROPS, side=SIDE)
        report['iou_to_sampled_glass'] = {
            k:float((v & sampled_glass).sum() / max(1,(v | sampled_glass).sum())) for k,v in variants.items()}
        report['iou_to_full_cycle_glass'] = {
            k:float((v & cycle_glass).sum() / max(1,(v | cycle_glass).sum())) for k,v in variants.items()}
        clips = crops(video, out)
        if args.models:
            report.update(diagnostics(args.models, clips, TICKS, out))
    (out/'review.json').write_text(json.dumps(report, indent=2, allow_nan=False)+'\n')
    print(out/'review.json', report['areas'], flush=True)
    return int(bool(report.get('findings')))


if __name__ == '__main__':
    raise SystemExit(main())
