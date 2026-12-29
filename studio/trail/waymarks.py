"""Draw weathered stone lights along the trail, at decreasing scales."""
from PIL import Image, ImageDraw
import random

def illuminate(still):
    rng=random.Random(2439)
    for x,y,scale in [(2528,918,.20),(1548,1020,.34),(2930,1218,.70),(750,1410,1.12)]:
        def xy(u,v):return round(x+scale*u),round(y+scale*v)
        def poly(color,*points):
            pen.polygon([xy(*p) for p in points],fill='#'+color)
        def stroke(color,*points,width=1):
            pen.line([xy(*p) for p in points],fill='#'+color,width=max(1,round(width*scale)))
        def oval(color,u,v,w,h):
            pen.ellipse([xy(u-w,v-h),xy(u+w,v+h)],fill='#'+color)
        pen=ImageDraw.Draw(still,'RGBA')
        oval('111c27aa',-12,-1,88,10)
        # Blocks have a wet bevel and a different value on each plane.
        for bottom,top,w,a in [(0,-24,67,48),(-20,-47,47,28),(-42,-144,23,17),(-143,-156,36,49),(-152,-170,50,53)]:
            poly('162732',(-w,bottom),(w,bottom-3),(a,top),(-a,top+2))
            poly('334447',(-w,bottom),(-4,bottom-1),(-1,top),(-a,top+2))
            poly('53615a',(-a,top+2),(-1,top),(a,top),(a-3,top+4),(-a,top+6))
            for _ in range(round(2.4*(bottom-top))):
                u=rng.uniform(-min(w,a),min(w,a))
                v=rng.uniform(top,bottom)
                stroke(rng.choice(['95a17945','02182466','d7cca322']),(u,v),(u+3,v-1),width=2)
        poly('1b292e',(-44,-170),(-44,-244),(43,-244),(43,-172))
        for u,w in [(-34,29),(3,31)]:
            poly('af602f',(u,-176),(u,-231),(u+w,-230),(u+w,-176))
            for j in range(52):
                t=1-abs(j-31)/32
                stroke('%02x%02x%02x'%(int(213+41*t),int(120+99*t),int(51+75*t)),(u,-230+j),(u+w,-230+j),width=2)
            stroke('fff1b1',(u+9,-182),(u+14,-205),(u+16,-183),width=4)
            stroke('703e2d',(u,-211),(u+w,-211),width=2)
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
        for _ in range(100):
            u=rng.uniform(-80,65)
            h=rng.uniform(1,31)
            stroke(rng.choice(['193328','263d2d','485a32','72814b']),(u,3),(u+h*.25,-h*.61),(u+h*.6,-h),width=2)
        center=xy(0,-201)
        size=round(scale*135)
        glow=Image.new('RGBA',(size*2,size*2))
        light=ImageDraw.Draw(glow)
        for j in range(size,0,-1):
            light.ellipse((size-j,size-j,size+j,size+j),fill=(255,157,63,round(75*(1-j/size)**2)))
        still.paste(glow,(center[0]-size,center[1]-size),glow)
    return still
