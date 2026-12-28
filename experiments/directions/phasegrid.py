"""A stationary threshold lattice in image coordinates, never frame noise."""
import numpy as np

BAYER = (np.array([[0,8,2,10],[12,4,14,6],[3,11,1,9],[15,7,13,5]])+.5)/16


def quantize(position, steps, dither=False):
    if not dither:
        return np.rint(position).astype(int) % steps
    if position.ndim != 2:
        raise ValueError('ordered dither requires image coordinates')
    y,x = np.ogrid[:position.shape[0],:position.shape[1]]
    base = np.floor(position)
    return (base+(position-base >= BAYER[y%4,x%4])).astype(int) % steps
