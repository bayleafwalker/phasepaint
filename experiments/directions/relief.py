"""Bake cast shadows and warm low-angle light from an authored height field."""
import numpy as np


def light_at(height, paint, minute):
    if (height.ndim != 2 or min(height.shape)<2 or paint.shape != (*height.shape,3)
            or not np.isfinite(height).all() or not np.isfinite(paint).all()
            or np.any(paint<0) or np.any(paint>255) or not np.isfinite(minute)):
        raise ValueError('expected finite relief and matching RGB paint')
    theta=(minute%1440-360)*np.pi/720
    rise, east=np.sin(theta),np.cos(theta)
    z=height.astype(float)
    sky=np.array([.14,.20,.36]) + max(0.,rise)*np.array([.18,.19,.12])
    if rise<=1e-10:
        return np.rint(paint*sky).astype(np.uint8)
    # Parallel light travelling horizontally across the image. Compare the
    # height of each ray against its running horizon from the up-sun edge.
    slope=rise/max(abs(east),1e-10)
    path=z if east>0 else z[:,::-1]
    potential=path+np.arange(z.shape[1])*slope
    clear=potential>=np.maximum.accumulate(potential,axis=1)-1e-8
    if east<0:
        clear=clear[:,::-1]
    dy,dx=np.gradient(z)
    diffuse=np.maximum(0,(rise+east*dx)/np.sqrt(1+dx*dx+dy*dy))
    sun=np.array([1.13,.53,.27])*(1-rise)+np.array([.68,.61,.52])*rise
    return np.clip(np.rint(paint*(sky+(diffuse*clear)[...,None]*sun)),0,255).astype(np.uint8)
