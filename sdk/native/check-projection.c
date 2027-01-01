// Count hits by visiting every output centre, without the inverse
// projection or any renderer-side geometry or clock helpers.
#include "panorama.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>

enum { LINE=2000000 };
static int hit(int y) { return y>=LINE-5 && y<LINE+2; }

int main(void) {
    const uint8_t input[]=
        "PN01[\"Shore\",1,4000000,1,[[\"tide\",7]],[[1,1,0,0,255,-1,0]],"
        "[[-1,0,[0,0],[[0,0,0,1999995,1,2000002]]]],[2000000,0,0,1],[]]";
    pp_panorama *world=NULL;
    assert(!pp_panorama_open(input,sizeof input-1,&world));
    unsigned cases=0;
    int bad=getenv("PP_BAD_PROJECTION")!=NULL;
    const int heights[]={1,2,3,7,8,9,15,16,17,31,32,63,64,127,255,719,720,1439,1440};
    for(size_t i=0;i<sizeof heights/sizeof *heights;i++){
        int h=heights[i];
        for(int extent=1;extent<=65;extent++){
            int height=extent==65?4000000:extent;
            int radius=extent==65?0:height/2+6;
            for(int offset=-radius;offset<=radius;offset++){
                int top=LINE-height/2+offset;
                pp_request q={0,{0,top,1,height},1,h,NULL,0};
                pp_panorama_work cost;
                assert(pp_panorama_estimate(world,&q,&cost)==PP_OK);
                uint64_t lines=0;
                for(int row=0;row<h;row++){
                    int y=top+(int64_t)(2*row+1)*height/(2*h);
                    lines+=hit(y);
                    if(y>=LINE)lines+=hit(2*LINE-1-y+bad);
                }
                if(cost.edges!=lines || cost.writes!=lines+h){
                    fprintf(stderr,"row count mismatch at y=%d height=%d output=%d\n",top,height,h);
                    return 1;
                }
                cases++;
            }
        }
    }
    pp_panorama_close(world);
    printf("%u direct and mirrored projection cases matched forward sampling\n",cases);
}
