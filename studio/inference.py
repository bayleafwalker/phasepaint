"""Optional CPU inference on verified, local checkpoints. No hub loaders."""
import hashlib
import os
from pathlib import Path
import sys
import tarfile
import tempfile

import numpy as np
from PIL import Image
import torch

os.environ['HF_HUB_OFFLINE'] = '1'
os.environ['TORCH_FORCE_WEIGHTS_ONLY_LOAD'] = '1'
torch.set_num_threads(min(4, torch.get_num_threads()))
REV = '82e02e8029753ad4ef13cf06be7f4fc5facdda4d'


def verify(models, mask_only):
    for line in Path(__file__).with_name('SHA256SUMS').read_text().splitlines():
        digest, name = line.split()
        if mask_only and not name.startswith('sam/'):
            continue
        with (models/name).open('rb') as f:
            if hashlib.file_digest(f, 'sha256').hexdigest() != digest:
                raise ValueError(f'weight or source digest mismatch for {name}')


@torch.inference_mode()
def segment(models, rgb, box, points):
    from transformers import Sam2Model, Sam2Processor
    directory = models/'sam'
    proc = Sam2Processor.from_pretrained(directory, local_files_only=True)
    net, info = Sam2Model.from_pretrained(directory, local_files_only=True,
                                          use_safetensors=True, output_loading_info=True)
    if info['missing_keys'] or info['mismatched_keys']:
        raise ValueError('incomplete SAM 2 image encoder or mask decoder')
    net.eval()
    inputs = proc(images=Image.fromarray(rgb), input_boxes=[[list(box)]],
                  input_points=[[list(map(list, points))]], return_tensors='pt')
    result = net(**inputs)
    scores = result.iou_scores.flatten()
    index = scores.argmax().item()
    masks = proc.post_process_masks(result.pred_masks, inputs['original_sizes'])[0]
    return masks[0, index].numpy().astype(bool), scores[index].item()


def state(file):
    return torch.load(file, map_location='cpu', weights_only=True)


def tracker(models):
    # Load only the official predictor and its model modules from the pinned
    # archive. No setup.py, torch.hub, archive links or remote model code.
    prefix = f'co-tracker-{REV}/'
    with tempfile.TemporaryDirectory() as folder, tarfile.open(models/'tracker.tar.gz') as archive:
        for member in archive:
            part = member.name.removeprefix(prefix)
            if (member.isfile() and part.endswith('.py') and
                    (part in ('cotracker/__init__.py', 'cotracker/predictor.py') or
                     part.startswith('cotracker/models/'))):
                target = Path(folder)/part
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(archive.extractfile(member).read())
        sys.path.insert(0, folder)
        try:
            from cotracker.predictor import CoTrackerPredictor
            net = CoTrackerPredictor(checkpoint=None).eval()
        finally:
            sys.path.pop(0)
    weights = state(models/'scaled_offline.pth')
    net.model.load_state_dict(weights.get('model', weights))
    return net


def tracking(models, lantern, ticks):
    net = tracker(models)
    xy = [(61, 93), (78, 93), (96, 93), (68, 93)]
    query = torch.tensor([[[0., x, y] for x,y in xy]])
    tracks, visible = net(lantern[None], queries=query)
    shift = tracks[0] - query[0, :, 1:]
    drift = torch.linalg.vector_norm(shift, dim=-1)
    peak = float(drift.max())
    # Positive control on the same texture with a known camera translation.
    test = torch.stack([torch.roll(lantern[0], i, dims=-1) for i in range(5)])
    moved, _ = net(test[None], queries=query)
    dx = (moved[0, -1, :, 0] - query[0, :, 1]).median().item()
    return dict(local_xy=xy, ticks=ticks, offsets_xy=shift.tolist(), visible=visible[0].tolist(),
                max_pinned_drift_px=peak, control_4px_right_estimate=dx,
                action='Inspect tracker drift at fixed panes. Preserve authored pins.' if peak>1
                else 'Keep the lighthouse fixed. No geometric correction suggested.')


@torch.inference_mode()
def flow(models, clips, out):
    from torchvision.models.optical_flow import raft_small
    from torch.nn.functional import grid_sample
    net = raft_small(weights=None).eval()
    net.load_state_dict(state(models/'raft_small_C_T_V2-01064c6d.pth'))
    # Compare identical images, a known shift, pinned light and moving foam.
    light, foam = clips['lantern'], clips['foam']
    a = torch.stack([light[0], light[0], light[0], foam[0]])
    b = torch.stack([light[0], torch.roll(light[0], 4, dims=-1), light[2], foam[2]])
    f, rev = net(torch.cat([a,b]), torch.cat([b,a]))[-1].chunk(2)
    h,w = a.shape[-2:]
    y,x = torch.meshgrid(torch.arange(h), torch.arange(w), indexing='ij')
    dest = torch.stack([x,y]) + f
    coords = dest.permute(0,2,3,1) / torch.tensor([w-1,h-1]) * 2 - 1
    residual = (f + grid_sample(rev, coords, align_corners=True)).norm(dim=1)
    valid = (coords.abs()<=1).all(-1)
    mag = f.norm(dim=1)
    rows = {}
    for i,name in enumerate(['identical','right_4px','lantern','foam']):
        delta = residual[i][valid[i]]
        rows[name] = dict(median_dx=float(f[i,0,20:-20,20:-20].median()),
                          p95_px=float(mag[i].quantile(.95)),
                          p95_roundtrip_px=float(delta.quantile(.95)))
        if i >= 2:
            heat = torch.where(valid[i], residual[i], 0)
            Image.fromarray((heat*128).clamp(0,255).byte().numpy()).save(out/f'{name}-flow-error.png')
            j = int(heat.argmax())
            rows[name]['inspect_local_xy'] = [j%w,j//w]
    # A single crop can contain independently moving materials. Make a
    # counter-flow control from the original foam texture and score each
    # half away from the artificial seam and image boundaries.
    texture = clips['foam'][0].clone()
    split = w // 2
    crossed = texture.clone()
    crossed[:, :, :split] = torch.roll(texture[:, :, :split], 4, dims=-1)
    crossed[:, :, split:] = torch.roll(texture[:, :, split:], -4, dims=-1)
    cf = net(torch.stack([texture, crossed]), torch.stack([crossed, texture]))[-1][0]
    crossing = {}
    for name, region, expected in (
            ('left_moves_right', (slice(24,h-24), slice(24,split-24)), 4),
            ('right_moves_left', (slice(24,h-24), slice(split+24,w-24)), -4)):
        dy, dx = cf[1][region], cf[0][region]
        crossing[name] = dict(median_dx=float(dx.median()), median_dy=float(dy.median()),
                              expected_dx=expected,
                              p95_endpoint_error_px=float(torch.hypot(dx-expected,dy).quantile(.95)))
    crossing['separate_directions_recovered'] = bool(
        crossing['left_moves_right']['median_dx'] > 2 and
        crossing['right_moves_left']['median_dx'] < -2)
    rows['crossing'] = crossing
    # Compare interior fluid pixels against the inverse of the two integer
    # source-sampling paths in the demo. Avoid mixed materials at the banks.
    source = np.asarray(Image.open(Path(__file__).resolve().parents[1]/'demo.png').convert('RGB'))
    r,g,b = source[528:720,500:692].astype(np.int16).transpose(2,0,1)
    sea = (g>r+15) & (b>r+8) & (g>52)
    interior = np.logical_and.reduce([np.roll(sea,i,axis=1) for i in range(-2,3)])
    interior[:, :2] = interior[:, -2:] = False
    row = np.arange(528,720)[:,None]//3
    sample = lambda t: np.rint(.87*np.sin(t*np.pi/48-row*.34))
    exact_dx = sample(0)-sample(24)
    err = np.hypot(f[3,0].numpy()-exact_dx, f[3,1].numpy())[interior]
    rows['foam'].update(interior_count=int(err.size), median_authored_error_px=float(np.median(err)),
                        p95_authored_error_px=float(np.quantile(err,.95)))
    return dict(ticks=[0,24], regions=rows,
                action='Review bright roundtrip errors near the reported pixels. Crossing is a synthetic opposite-flow control; retain separate authored lanes.')


def perceptual(models, clips, ticks):
    import lpips
    net = lpips.LPIPS(net='squeeze', pnet_rand=True, pretrained=False, verbose=False).eval()
    # Load torchvision's SqueezeNet features in LPIPS's seven sliced blocks.
    sq = state(models/'squeezenet1_1-b8a52dc0.pth')
    net.net.load_state_dict({k:sq['features.'+k.split('.',1)[1]] for k in net.net.state_dict()})
    calibration = state(Path(lpips.__file__).parent/'weights/v0.1/squeeze.pth')
    for i, layer in enumerate(net.lins):
        layer.model[1].weight.copy_(calibration[f'lin{i}.model.1.weight'])
    ranks = []
    for name,data in clips.items():
        scores = net(data[0:1].expand_as(data), data).flatten().tolist()
        for tick,score in zip(ticks, scores):
            ranks.append(dict(crop=name, tick=tick, lpips=score))
    ranked = sorted(ranks, key=lambda x:x['lpips'], reverse=True)
    return dict(ranking=ranked, action='Compare the highest-distance crops with tick 0 in contact.png. Check intentional light before changing motion.')


@torch.inference_mode()
def diagnostics(models, clips, ticks, out):
    raw = {name:torch.from_numpy(a).permute(0,3,1,2).float() for name,a in clips.items()}
    norm = {name:a/127.5-1 for name,a in raw.items()}
    return dict(cotracker=tracking(models, raw['lantern'], ticks),
                raft=flow(models, norm, out), lpips=perceptual(models, norm, ticks))
