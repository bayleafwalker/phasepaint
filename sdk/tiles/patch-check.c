// Local oracle for a complete PT01 print. Share exactly the host's input
// checks and ground extraction. The output reads only declared dirty cells.
#define main tile_export_main
#include "render.c"
#undef main
#include <inttypes.h>
#include <string.h>
#include <time.h>

static uint32_t reference[W*H],retained[W*H],cells[W/8*H/8];

int main(int argc,char **argv){
    uint32_t d[32];
    if(argc!=2||preflight(argv[1],d)!=1)return 2;
    if(d[1]&&(!read_asset(argv[1],"ground.rgba",frame,sizeof frame)||crc(frame,sizeof frame)!=d[2]))return 2;
    uint64_t area=0,calls=0;
    clock_t base=0,patch=0;
    pp_target dst={(uint8_t*)reference,sizeof reference,W*4};
    for(int i=0;i<9;i++){
        pp_scene *scene=load(argv[1],i,d);
        pp_scene_info info;
        pp_renderer *r,*full;
        if(!scene||pp_describe(scene,&info)||info.width!=W||info.height!=H||
           pp_create_renderer(scene,&r)||pp_create_renderer(scene,&full))return 2;
        size_t start=i/3*H*STRIDE+i%3*W*4;
        pp_target ground={(uint8_t*)frame+start,sizeof frame-start,STRIDE};
        if(d[1]&&(pp_set_ground(r,&ground)||pp_set_ground(full,&ground)))return 2;
        for(int j=-1;j<3600;j++){
            pp_request q={j<0?3599u:(unsigned)j,{0,0,W,H},W,H,NULL,0};
            const uint32_t *surface;
            uint64_t a,b;
            clock_t t=clock();
            if(pp_render(full,&q,&dst,&a))return 2;
            base+=clock()-t;
            t=clock();
            if(pp_patch(r,&q,cells,W/8*H/8,&surface,&b))return 2;
            for(int y=0;y<H;y+=8){
                int x=0;
                while(x<W){
                    if(!cells[y/8*(W/8)+x/8]){x+=8;continue;}
                    int left=x;
                    while(x<W&&cells[y/8*(W/8)+x/8])x+=8;
                    if(j>=0){area+=8*(x-left);calls++;}
                    for(int k=0;k<8;k++){
                        int pos=(y+k)*W+left;
                        memcpy(retained+pos,surface+pos,(x-left)*4);
                    }
                }
            }
            patch+=clock()-t;
            if(a!=b||memcmp(reference,retained,sizeof reference)||memcmp(reference,surface,sizeof reference)){
                fprintf(stderr,"Mismatch at tile %d sample %d\n",i,j);return 1;
            }
        }
        pp_destroy_renderer(r);pp_destroy_renderer(full);pp_close(scene);
    }
    printf("marked=%" PRIu64 " percent=%.4f strips/frame=%.1f fullCPUms=%.3f patchCPUms=%.3f\n",
       area,100.0*area/(3600.*9*W*H),calls/3600.,1000.*base/CLOCKS_PER_SEC/3601,1000.*patch/CLOCKS_PER_SEC/3601);
}
