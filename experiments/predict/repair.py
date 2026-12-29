"""Propose cyclic pin positions from observed parent-local offsets only."""
import json
import sys

import torch

from predict import fit_linear, simulate, train


def models():
    # The painter's paths never enter the training tensors.
    training = simulate(512, seed=1)
    return {'linearGraph': fit_linear(training), 'compact': train(training, True, 6),
            'graph': train(training, True)}


def gaps(path):
    if not 1 <= len(path) <= 384 or all(p is None for p in path):
        raise ValueError('expected 1..384 poses with an observed pin')
    n = len(path)
    for i, point in enumerate(path):
        if point is None or path[(i+1) % n] is not None:
            continue
        j = i+1
        while path[j % n] is None:
            j += 1
        yield i, j


@torch.inference_mode()
def propose(paths, root, networks):
    """Batch forward and reverse predictions for arbitrary circular gaps."""
    results = [{name: list(p) for name in ['hold', 'interpolate', 'hermite', 'harmonic', *networks]}
               for p in paths]
    batch = []
    for case, path in enumerate(paths):
        # A single periodic component uses the entire visible arc. Sparse
        # observations fall back to interpolation rather than an unstable fit.
        angle = torch.arange(len(path),dtype=torch.float64)*(2*torch.pi/len(path))
        basis = torch.stack([torch.ones_like(angle),angle.cos(),angle.sin()],dim=1)
        visible = [i for i,p in enumerate(path) if p is not None]
        if len(visible)>=4 and torch.linalg.cond(basis[visible])<10:
            values = torch.tensor([path[i] for i in visible],dtype=torch.float64)
            weights = torch.linalg.lstsq(basis[visible],values).solution
            fit = (basis@weights).round().int().tolist()
            results[case]['harmonic'] = [p if p is not None else fit[i] for i,p in enumerate(path)]
        for left, right in gaps(path):
            def pair(i, step):
                p = path[i % len(path)]
                return [path[(i+step) % len(path)] or p, p]
            batch.append((case, left, right, pair(left, -1), pair(right, 1)))
    if not batch:
        return results
    anchors = torch.tensor([pair for row in batch for pair in row[3:]], dtype=torch.float32)
    previous, current = anchors.unbind(1)
    if not torch.isfinite(anchors).all():
        raise ValueError('nonfinite observations')
    states = {name:(previous,current) for name in networks}
    length = max(r-l for _,l,r,*_ in batch)
    forecasts = {name:[] for name in networks}
    for _ in range(length-1):
        for name, network in networks.items():
            a,b = states[name]
            # One selected pin in the parent frame. The parent socket is
            # stationary at zero and there are no observed child reactions.
            socket = torch.zeros_like(b)
            features = torch.cat((b,b-a,torch.full_like(b[:,:1],float(root)),
                                  socket if root else -b,socket),dim=1)
            c = 2*b-a+network.net(features)
            if not torch.isfinite(c).all():
                raise ValueError('nonfinite prediction')
            forecasts[name].append(c)
            states[name] = b,c
    for i,(case,left,right,_,_) in enumerate(batch):
        a,b = current[2*i:2*i+2]
        da,db = previous[2*i:2*i+2]
        width = right-left
        for k in range(1,width):
            t = k/width
            frame = (left+k) % len(paths[case])
            predictions = {'hold':a,'interpolate':a*(1-t)+b*t,
                           'hermite':a*(1-3*t*t+2*t**3)+b*(3*t*t-2*t**3)+
                           width*t*(1-t)*((a-da)*(1-t)+(b-db)*t)}
            if results[case]['harmonic'][frame] is None:
                predictions['harmonic'] = predictions['interpolate']
            for name,values in forecasts.items():
                predictions[name] = values[k-1][2*i]*(1-t)+values[width-k-1][2*i+1]*t
            for name,point in predictions.items():
                results[case][name][frame] = point.round().int().tolist()
    return results


def repair(path, root, networks, *, explain=False):
    """Rank methods on other visible pins. Never withhold the last observation."""
    if any(r-l>13 for l,r in gaps(path)):
        raise ValueError('add an observed pin at least every 13 poses')
    # Match the longest gap where visible arcs permit this. Test circular
    # windows, including gaps which cross the last-to-first seam.
    n = len(path)
    trials = [path]
    held = []
    width = max((r-l-1 for l,r in gaps(path)), default=1)
    while width and not held:
        for i in range(n):
            indices = [(i+j)%n for j in range(width)]
            if width>=n or any(path[j] is None for j in indices):
                continue
            if path[(i-1)%n] is None or path[(i+width)%n] is None:
                continue
            test = path.copy()
            for index in indices:
                test[index] = None
            trials.append(test)
            held.append(indices)
        if not held:
            width -= 1
    forecasts = propose(trials,root,networks)
    scores = {}
    for method in forecasts[0]:
        errors = [sum((a-b)**2 for a,b in zip(path[i],out[method][i]))
                  for indices,out in zip(held,forecasts[1:]) for i in indices]
        scores[method] = (sum(errors)/len(errors))**.5 if errors else None
    # Prefer interpolating between measured pins in a tie.
    best = min(['interpolate',*scores],key=lambda name:scores[name] or 0)
    result = dict(candidates=forecasts[0], heldOutRMS=scores, recommended=best,
                  heldWidth=width, heldWindows=len(held))
    if explain:
        # Keep test-only held windows separate from ordinary review files.
        result['windows'] = [
            dict(indices=indices, pins={m: [points[i] for i in indices]
                                       for m, points in prediction.items()})
            for indices, prediction in zip(held, forecasts[1:])]
    return result


if __name__ == '__main__':
    torch.set_num_threads(1)
    request = json.load(sys.stdin)
    networks = models()
    result = repair(request['path'],request['root'],networks)
    if 'tests' in request:
        result['tests'] = propose(request['tests'],request['testsRoot'],networks)
    print(json.dumps(result,allow_nan=False))
