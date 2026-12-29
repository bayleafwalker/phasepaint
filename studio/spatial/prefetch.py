"""Rehearse rear paint arriving one camera position ahead of a turn."""
import argparse
import copy
import json
from hashlib import sha256
from pathlib import Path

import numpy as np

if __package__:
    from .scene import Stage, check, integer
else:
    from scene import Stage, check, integer


class Backing:
    """Authoring cache. Both endpoints already have the same stage geometry."""
    def __init__(self, scene):
        self.stage = copy.copy(scene)
        self.stage.back = scene.back.copy()
        self.stage.back[~scene.source] = 0
        self.stage.provenance = scene.source.astype(np.uint8)

    def addresses(self, camera):
        s = self.stage
        start, bits = s.views[integer(camera, -s.radius, s.radius)]
        mask = np.unpackbits(bits, count=s.h*s.w).reshape(s.shape)
        window = self.stage.provenance[:, start:start+s.w]
        y, x = np.nonzero(mask & (window == 0))
        return y * s.source.shape[1] + x + start

    def receive(self, camera, payload, expected):
        addresses = self.addresses(camera)
        check(len(payload) == 3*len(addresses), "incomplete backing")
        check(signature(addresses, payload) == expected, "wrong backing or view")
        self.stage.back.reshape(-1, 3)[addresses] = np.frombuffer(payload, np.uint8).reshape(-1, 3)
        self.stage.provenance.ravel()[addresses] = 2


def signature(addresses, payload):
    return sha256(addresses.astype('<u4').tobytes()+payload).digest()


def rehearse(scene, route):
    """Cover every allowed sway and turn at each stop. Check actual RGB on arrival."""
    check(1 <= len(route) <= 256, "expected 1..256 stops")
    receiver = Backing(scene)
    sender = Backing(scene)
    rows = []
    for i, camera in enumerate(route):
        addresses = sender.addresses(camera)
        check(scene.provenance.ravel()[addresses].all(), f"missing paint at camera {camera}")
        payload = scene.back.reshape(-1, 3)[addresses].tobytes()
        pin = signature(addresses, payload)
        # Deliver before leaving the preceding view. No state transition on rejection.
        receiver.receive(camera, payload, pin)
        sender.stage.provenance.ravel()[addresses] = 2
        check(receiver.stage.missing(camera) == 0, "incomplete view")
        for t in range(12):
            args = dict(camera=camera, sample=i*12+t, sway=t, turn=(i+t)%12, weather='snow')
            check(np.array_equal(scene.frame(**args).pixels(), receiver.stage.frame(**args).pixels()),
                  "rehearsal differs from painted view")
        rows.append(dict(camera=camera, pixels=len(addresses), rgbBytes=len(payload),
                         pin=pin.hex(), readyBefore=i))
    return dict(base=scene.spec['base'], views=rows, frames=12*len(rows),
                rgbBytes=sum(r['rgbBytes'] for r in rows),
                availablePixels=int(scene.required.sum()))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('stage', type=Path)
    parser.add_argument('report', type=Path)
    parser.add_argument('--route', nargs='+', type=int)
    args = parser.parse_args()
    scene = Stage(args.stage)
    route = args.route or [*range(-scene.radius, scene.radius+1), *range(scene.radius-1, -scene.radius-1, -1)]
    report = rehearse(scene, route)
    with args.report.open('x') as out:
        json.dump(report, out, indent=2)
    print(f"{report['frames']} sparse stage comparisons · {report['rgbBytes']} bytes of rear RGB")
