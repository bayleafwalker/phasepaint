"""Compare clock period sets by exact repeat, hour coverage, and near-start realignment."""
from __future__ import annotations
import itertools, math
import numpy as np

HOUR = 43_200
SHIPPED = (96, 156, 372)
PRIMES = (97, 157, 373)
CANDIDATE = (95, 158, 377)
ALL_SHIPPED = (96, 97, 156, 372, 913, 43_200, 1_036_800)


def first_realign(periods, horizon=6_000_000, tolerance=1/32, min_lag=None):
    """First positive tick where every clock is within tolerance of its phase-zero pose."""
    periods = tuple(periods)
    min_lag = min(periods) if min_lag is None else int(min_lag)
    if min_lag < 1 or min_lag > horizon: return None
    t = np.arange(min_lag, horizon + 1, dtype=np.int64)
    ok = np.ones(horizon - min_lag + 1, dtype=bool)
    for d in periods:
        r = t % d
        ok &= np.minimum(r, d-r) <= d*tolerance
    hits = np.flatnonzero(ok)
    return int(t[hits[0]]) if hits.size else None


def stats(periods, horizon=HOUR, search_horizon=6_000_000):
    periods = tuple(int(d) for d in periods)
    if not periods or any(d < 1 for d in periods):
        raise ValueError('periods must be positive integers')
    t = np.arange(1, horizon + 1, dtype=np.int64)
    poses = np.zeros(horizon, dtype=np.int64)
    for d in periods:
        poses = poses * 16 + (t % d) * 16 // d
    lcm = math.lcm(*periods)
    realign = first_realign(periods, search_horizon)
    return {
        'periods': list(periods),
        'exact_repeat_ticks': lcm,
        'exact_repeat_hours': round(lcm / HOUR, 2),
        'realign_ticks': realign,
        'realign_minutes': None if realign is None else round(realign / 720, 2),
        'seen_in_hour': round(len(np.unique(poses)) / 16**len(periods), 4),
    }


def search_within_three_percent(shipped=SHIPPED, horizon=6_000_000):
    """Maximize first near-realignment over all integer triples in each +/-3% band."""
    choices = [range(math.ceil(d*.97), math.floor(d*1.03)+1) for d in shipped]
    if horizon < max(shipped) or horizon > 6_000_000:
        raise ValueError('search horizon must cover a full cycle and be at most 6000000')
    # Search in increasing time slabs. A triple exits as soon as its first
    # near return is seen. This also handles periods that miss the cutoff.
    remaining = set(itertools.product(*choices))
    winner = None
    for start in range(min(choices[0]), horizon+1, 65536):
        t = np.arange(start, min(start+65536,horizon+1), dtype=np.int64)
        masks = {}
        for d in set(itertools.chain.from_iterable(remaining)):
            r = t % d
            masks[d] = np.minimum(r,d-r)*32 <= d
        pairs = {}
        for a,b,c in sorted(remaining):
            if (a,b) not in pairs:
                pairs[a,b] = np.flatnonzero(masks[a] & masks[b] & (t>=a))
            ix = pairs[a,b]
            hit = np.flatnonzero(masks[c][ix])
            if len(hit):
                tick = int(t[ix[hit[0]]])
                if winner is None or tick > winner[0]:
                    winner = (tick,(a,b,c))
                remaining.remove((a,b,c))
        if not remaining:
            return {'ticks':winner[0], 'periods':list(winner[1])}
    raise ValueError('horizon too short to rank all period triples')


def report():
    result = {name: stats(periods) for name, periods in {
        'shipped': SHIPPED, 'candidate_95_158_377': CANDIDATE, 'nearby_primes': PRIMES,
    }.items()}
    result['search_within_3_percent'] = search_within_three_percent()
    result['all_seven_shipped_exact_repeat_years'] = round(math.lcm(*ALL_SHIPPED) / 12 / 86400 / 365.25, 1)
    return result

if __name__ == '__main__':
    import json
    print(json.dumps(report(), indent=2))
