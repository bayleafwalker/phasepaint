"""Carve charred splits in the dark part of the exposure."""
import numpy as np
from scipy.ndimage import gaussian_filter

def carve(plate, base, coal, *, visible=(1,2,3), owners=None):
    # Stationary contours traced in quarter-size world coordinates. Work
    # along each split so the grain follows the timber through the shadows.
    hearth=plate.copy()
    rng=np.random.default_rng(413)
    def split(index,a,b,r):
        dx,dy=b[0]-a[0],b[1]-a[1]
        length=np.hypot(dx,dy)
        x0,y0=[max(0,int(4*(min(c,d)-r*1.6))) for c,d in zip(a,b)]
        x1,y1=[int(4*(max(c,d)+r*1.6)) for c,d in zip(a,b)]
        region=plate[y0:y1,x0:x1]
        source=hearth[y0:y1,x0:x1]
        light=base[y0:y1,x0:x1]
        y,x=np.indices(region.shape,dtype='f')
        x=(x+x0)/4-a[0]
        y=(y+y0)/4-a[1]
        t=(x*dx+y*dy)/length
        h=(y*dx-x*dy)/length
        noise=rng.standard_normal(region.shape,dtype='f')
        grit=gaussian_filter(noise,2)*6
        bark=gaussian_filter(noise,10)*31
        if index not in visible:return
        g=h+2.1*np.sin(.043*t+.035*h)+.7*bark+.28*grit+3*np.sin(.115*h+.028*t)
        wall=r*(1-.12*t/length)+1.8*bark+2.7*np.sin(.1*t)+2*np.sin(.20*t)
        cap=np.hypot(t/.51,h)
        along=(t>0)&(t<length+2*bark+6*np.sin(.24*h))
        wood=((along&(abs(h)<wall))|((t<=0)&(cap<wall)))
        if owners is not None:owners[y0:y1,x0:x1][wood]=index
        top=1-(h/wall)
        grain=np.sin(.67*g+.24*np.cos(.17*t))+.58*np.sin(2.2*g)
        split=np.abs(np.sin(.23*g+.3*np.sin(.14*g)))
        val=.65+1.3*top+.056*(light-27)+.76*grain+.55*bark+.15*grit
        val+=1.8*(h< -wall*.79)
        val-=2*(split<.19)
        transverse=np.sin(.083*t+.38*np.sin(.17*h)+.13*bark)
        val-=2.2*(abs(transverse)<.15)*(np.cos(.2*g+.1*t)>-.3)
        rings=np.hypot((t+1)/.51,h+3)+.47*grit+.78*bark
        end=4.2+.63*bark+.18*grit+np.sin(.91*rings)+.38*top
        end-=3*(np.abs(h-.31*t+1.2*bark)<1.5)
        val=np.where(t<=0,end,val)
        ember=(split<.14)&(h<4)&(bark>-.24)&(light>33)&along
        ink=np.where(ember,coal+(grit>1),np.clip(np.rint(val),0,9))
        # Only the original hearth may show through a fading split.
        # All bark and cracks from earlier splits are behind this one.
        fade=np.clip((length-t)/62,0,1)*np.clip((495-(y+a[1]))/65,0,1)
        fade*=np.clip((81-light)/29,0,1)
        shaded=np.where(source<14,np.rint(source+(ink-source)*fade),np.where(fade>.54,ink,source))
        region[wood]=np.where((source>=coal)|(ink>=coal),np.maximum(source,ink),shaded)[wood]

    split(1,(143,338),(492,396),51)
    split(2,(780,359),(457,457),42)
    split(3,(456,345),(186,514),51)
    return plate
