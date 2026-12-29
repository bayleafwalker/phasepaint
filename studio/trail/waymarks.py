"""Draw weathered stone lights along the trail, at decreasing scales."""
from PIL import Image, ImageDraw
import random
import numpy as np
from scipy.ndimage import gaussian_filter

LIGHTS=((2528,918,.20),(1548,1020,.34),(2930,1218,.70),(750,1410,1.12))


def exposed(rows,cols):
    """Leave a run radius around solid stone, without masking falling rain."""
    keep=np.ones(len(rows),bool)
    for x,y,s in LIGHTS:
        height=(y-rows)/s
        half=np.select([height<46,height<141,height<226,height<282],[68,24,54,86],22)
        keep&=(height<0)|(height>318)|(abs(cols-x)>half*s+4)
    return keep


def illuminate(still, lights=15):
    rng=random.Random(2439)
    for index,(x,y,scale) in enumerate(LIGHTS):
        lit=bool(lights & (1<<index))
        def xy(u,v):return round(x+scale*u),round(y+scale*v)
        def poly(color,*points):
            pen.polygon([xy(*p) for p in points],fill='#'+color)
        def stroke(color,*points,width=1):
            pen.line([xy(*p) for p in points],fill='#'+color,width=max(1,round(width*scale)))
        def oval(color,u,v,w,h):
            pen.ellipse([xy(u-w,v-h),xy(u+w,v+h)],fill='#'+color)
        pen=ImageDraw.Draw(still,'RGBA')
        # Cast against the actual verge. Wet edges take more amber than
        # the surrounding soil. Keep the original blades for occlusion.
        left,top=xy(-225,-395)
        box=(left,top,*xy(225,200))
        bank=np.array(still.crop(box),dtype='f')
        v,u=np.mgrid[box[1]:box[3],box[0]:box[2]]
        u,v=(u-x)/scale,(v-y)/scale
        luma=bank.mean(2)
        relief=luma-gaussian_filter(luma,max(.7,4*scale))
        pool=np.exp(-((u-10)/141)**2-((v-8)/55)**2)
        cast=np.exp(-((u+10)/83)**2-((v-3)/12)**2)
        spill=np.exp(-(u/103)**2-((v+204)/99)**2)
        wet=np.clip(.38+relief/45,.12,1.8)
        shine=np.exp(-(u/42)**2-((v-65)/81)**2)*np.clip(relief/46,0,1)
        shine*=.25+.75*np.sin(v*.36+np.sin(v*.13))**6
        tint=(wet*pool+1.6*spill+1.5*shine)[...,None]*[52,24,4]
        earth=(bank+tint*lit)*(1-.62*cast[...,None]*min(1,scale**2))
        def paste(rgb):
            still.paste(Image.fromarray(np.uint8(np.clip(rgb,0,255))),box)
        paste(earth)
        # Blocks have a wet bevel and a different value on each plane.
        for bottom,top,w,a in [(0,-24,67,48),(-20,-47,47,28),(-42,-144,23,17),(-143,-156,36,49),(-152,-170,50,53)]:
            poly('162732',(-w,bottom),(w,bottom-3),(a,top),(-a,top+2))
            poly('334447',(-w,bottom),(-4,bottom-1),(-1,top),(-a,top+2))
            poly('53615a',(-a,top+2),(-1,top),(a,top),(a-3,top+4),(-a,top+6))
            for _ in range(round(2.4*(bottom-top))):
                u=rng.uniform(-min(w,a),min(w,a))
                v=rng.uniform(top,bottom)
                stroke(rng.choice(['95a17945','02182466','d7cca322']),(u,v),(u+3,v-1),width=2)
        # A recessed wick seen through unequal panes in a turned housing.
        poly('18272a',(-44,-170),(-44,-244),(43,-244),(43,-172))
        for j in range(55):
            h=-231+j
            for i in range(-38,38,2):
                front=i<15
                glow=np.exp(-((i+6)/22)**2-((h+195)/29)**2)
                if not front:glow*=.42
                grain=rng.uniform(-7,7)+4*np.sin(i*1.6)
                level=(.62 if front else .32)+glow*.84+grain*.003
                level*=min(1,.42+j*.061,.64+(55-j)*.08)
                c=tuple(int(min(255,b+k*level)) for b,k in [(56,173),(32,133),(21,85)])
                if not lit:
                    # Cold sky caught in the wet panes. Keep the same random
                    # sequence so switching one light never redraws its neighbours.
                    level=(.65 if front else .23)+grain*.008+.17*np.sin(.36*i+.06*h)
                    level*=min(1,.35+j*.055,.5+(55-j)*.06)
                    c=tuple(int(b+k*level) for b,k in [(12,35),(27,50),(34,48)])
                pen.rectangle([xy(i,h),xy(i+2,h+1)],fill=c)
        if lit:
            poly('ffefb0',(-13,-184),(-14,-190),(-9,-199),(-10,-208),(-5,-200),(-2,-189),(-4,-184))
            stroke('fff9dd',(-9,-185),(-7,-192),width=4)
            stroke('6f4027',(-16,-182),(-2,-182),width=4)
            for i in [-37,15,37]:
                stroke('352b23',(i,-233),(i,-174),width=4)
                stroke('ad7243',(i-2,-225),(i-2,-179))
            stroke('643f2b',(-39,-215),(15,-213),(38,-216),width=2)
            stroke('f9c77a',(-36,-172),(14,-170),(36,-173),width=2)
            for j in range(5):
                stroke('bf783e55',(-46+j,-168+j),(12,-166+j),(45-j,-169+j),width=2)
        else:
            stroke('232e31',(-16,-182),(-2,-182),width=4)
            for i in [-37,15,37]:
                stroke('17242a',(i,-233),(i,-174),width=4)
                stroke('53655e',(i-2,-225),(i-2,-179))
            stroke('1d2b30',(-39,-215),(15,-213),(38,-216),width=2)
            stroke('65746c',(-36,-172),(14,-170),(36,-173),width=2)
        poly('11232a',(-85,-230),(-53,-245),(-20,-280),(17,-281),(53,-245),(85,-231),(41,-234),(0,-238),(-39,-234))
        poly('455551',(-85,-230),(-49,-254),(-20,-280),(5,-280),(-7,-247))
        poly('283d41',(-7,-247),(5,-280),(17,-281),(51,-254),(85,-231))
        stroke('91a27e',(-85,-230),(-49,-254),(-20,-280),(17,-281),(51,-254),width=3)
        oval('132734',0,-282,20,7)
        oval('344b46',1,-299,14,16)
        oval('90a376',-5,-308,6,3)
        for _ in range(115):
            u=rng.uniform(-69,68)
            v=-244-max(0,51-abs(u))*.76+rng.uniform(-4,6)
            oval(rng.choice(['445b38','728353','243d33','88925e']),u,v,rng.uniform(1,5),rng.uniform(1,3))
        # Let the existing bank cut back into the foot at different
        # heights. Narrow wet blades stay sharp even against the shaft.
        v,u=np.mgrid[box[1]:box[3],box[0]:box[2]]
        u,v=(u-x)/scale,(v-y)/scale
        lamp=np.asarray(still.crop(box),dtype='f')
        stone=(abs(lamp-earth).max(2)>3)&((v>-168)|(v<-235))
        noise=np.random.default_rng(x).standard_normal(u.shape)
        pits=gaussian_filter(noise,1)*18+gaussian_filter(noise,4)*62
        lamp+=stone[...,None]*(pits[...,None]+[3,3,1])
        lip=-20+9*np.sin(u*.084+x)+6*np.sin(u*.31)+.34*relief+pits*.41
        # A few broken tufts at the shaded end of the stone.
        for tu in (-45,-33,34):
            for _ in range(9):
                start=tu+rng.uniform(-10,10)
                length=rng.uniform(17,54)
                rise=np.clip((-v-10)/length,0,1)
                axis=start+rise*rng.uniform(-11,11)-rise**2*9
                blade=(abs(u-axis)<(1.7-rise))&(rise>0)&(rise<1)
                lamp[blade]=[38,56,47]+rise[blade,None]*[48,49,19]+pits[blade,None]
        blades=(bank[:,:,1]>bank[:,:,0]+5)&(relief>3)&(v>-59)&(abs(u)>14)
        lamp=np.where(((v>lip)|blades)[...,None],earth,lamp)
        lamp+=lit*np.exp(-(u/62)**2-((v+199)/56)**2)[...,None]*[35,19,3]
        depth=max(0,1-scale)
        mist=gaussian_filter(bank,(max(1,scale*39),)*2+(0,))
        lamp+=(mist-lamp)*(.46*depth**1.4*np.exp(-(u/121)**4-((v+148)/205)**6))[...,None]
        # Match the depth of field across the edge of each cutout.
        lamp+=(bank-lamp)*np.clip((v+61)/67,0,1)[...,None]*depth
        diff=lamp-bank
        focus=gaussian_filter(lamp,(.66+depth*1.55,)*2+(0,))
        mask=gaussian_filter(np.clip(abs(diff).max(2)/6,0,1),1)
        paste(lamp+(focus-lamp)*mask[...,None])
    return still
