#include "../native/phasepaint.h"
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>

// Nine independent Blood renderers write straight into one strided UHD target.
enum { W=1280, H=720, STRIDE=3*W*4 };
static uint8_t frame[3*H*STRIDE];

static uint64_t number(const char *arg) {
    char *end;
    errno=0;
    uint64_t n=strtoull(arg,&end,10);
    if(errno || *arg<'0' || *arg>'9' || *end) exit(2);
    return n;
}
static pp_scene *load(const char *dir, int i) {
    char path[4096];
    int len=snprintf(path,sizeof path,"%s/%d.lfb",dir,i);
    if(len<0 || (size_t)len>=sizeof path) return NULL;
    FILE *f=fopen(path,"rb");
    if(!f) return NULL;
    pp_scene *s=NULL;
    if(!fseek(f,0,SEEK_END)) {
        long n=ftell(f);
        if(n>=32 && n<=33554432) {
            rewind(f);
            uint8_t *b=malloc(n);
            if(b && fread(b,1,n,f)==(size_t)n && pp_open(b,n,NULL,&s)) s=NULL;
            free(b);
        }
    }
    fclose(f);
    return s;
}
int main(int argc,char **argv) {
    if(argc!=4) return 2;
    uint64_t first=number(argv[2]), count=number(argv[3]);
    if(!count || count>28800 || count-1>UINT64_MAX-first) return 2;
    pp_scene *s[9]={0};
    pp_renderer *r[9]={0};
    pp_target tile[9];
    int result=1;
    for(int i=0;i<9;i++) {
        pp_scene_info info;
        s[i]=load(argv[1],i);
        if(!s[i] || pp_describe(s[i],&info) || info.width!=W || info.height!=H ||
           info.hz!=60 || pp_create_renderer(s[i],&r[i])) {
            fprintf(stderr,"Invalid or missing 720p60 tile %d\n",i);
            goto done;
        }
        size_t start=i/3*H*STRIDE+i%3*W*4;
        tile[i]=(pp_target){frame+start,sizeof frame-start,STRIDE};
    }
    for(uint64_t j=0;j<count;j++) {
        pp_request q={first+j,{0,0,W,H},W,H,NULL,0};
        for(int i=0;i<9;i++) if(pp_render(r[i],&q,&tile[i],NULL)) goto done;
        if(fwrite(frame,1,sizeof frame,stdout)!=sizeof frame) goto done;
    }
    result=!!fflush(stdout);
done:
    for(int i=0;i<9;i++) {
        if(r[i]) pp_destroy_renderer(r[i]);
        if(s[i]) pp_close(s[i]);
    }
    return result;
}
