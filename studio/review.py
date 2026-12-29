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


def audit(rgb, video, mask):
    changed = np.any(video != video[0], axis=(0, 3))
    # No clouds east of x=1390. Only the four glass panes may change here.
    eligible = np.zeros_like(mask)
    eligible[:210, 1390:] = True
    glass = changed & eligible
    findings = []
    def report(bad, instruction):
        if bad.any():
            y, x = np.argwhere(bad)[0]
            findings.append(dict(pixels=int(bad.sum()), first_xy=[int(x), int(y)], action=instruction))
    report(glass & ~mask, 'Inspect unmasked animation in the lighthouse crop.')
    report(mask & ~changed, 'Remove still pixels from the motion mask or restore their clock.')
    pinned = np.zeros_like(mask)
    pinned[82:107, 1469:1472] = True
    report(pinned & np.any(video != rgb, axis=(0, 3)), 'Restore the central mullion to source paint.')
    # A clock can repeat perfectly and still run backwards. The four
    # centre pixels have an independently computable palette schedule.
    for x, y in POINTS:
        phase = np.floor((1499-x)/11)/16 + np.asarray(TICKS)/96
        gain = ((1+np.cos(2*np.pi*phase))/2)**4
        expected = np.clip(np.rint(124+168*gain), 0, 255)
        wrong = np.nonzero(video[:, y, x, 0] != expected)[0]
        if len(wrong):
            findings.append(dict(first_xy=[x,y], tick=TICKS[wrong[0]],
                                 action='Check glass phase and direction at this pane.'))
    repeat = np.any(video[0] != video[TICKS.index(96)], axis=2)
    report(repeat & eligible, 'Check the 96-tick lantern repeat.')
    report(repeat & (np.arange(H)[:, None] >= 358), 'Check the 96-tick sea repeat.')
    if not changed[528:, 500:692].any():
        findings.append(dict(action='Restore the frozen surf clock.', first_xy=[500, 528]))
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
        video = np.stack(list(frames(args.player)))
        if args.inject_fault:
            video[2, 90, 1470] ^= 255
            video[:, 528:, 500:692] = video[0, 528:, 500:692]
        glass, findings = audit(rgb, video, mask)
        _, report['regions'] = track_regions(mask, glass)
        export(glass, out/'observed.png')
        report.update(ticks=TICKS, findings=findings, injected=args.inject_fault,
                      sampled_rgb_sha256=hashlib.sha256(video).hexdigest(),
                      crops_xy=CROPS, side=SIDE)
        report['iou_to_sampled_glass'] = {
            k:float((v & glass).sum() / max(1,(v | glass).sum())) for k,v in variants.items()}
        clips = crops(video, out)
        if args.models:
            report.update(diagnostics(args.models, clips, TICKS, out))
    (out/'review.json').write_text(json.dumps(report, indent=2, allow_nan=False)+'\n')
    print(out/'review.json', report['areas'], flush=True)
    return int(bool(report.get('findings')))


if __name__ == '__main__':
    raise SystemExit(main())
