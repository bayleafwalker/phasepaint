#include "../native/phasepaint.h"
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>

// Nine independent Blood renderers write straight into one strided UHD target.
enum { W=1280, H=720, STRIDE=3*W*4 };
static uint32_t frame[3*H*STRIDE/4];

static uint64_t number(const char *arg) {
    char *end;
    errno=0;
    uint64_t n=strtoull(arg,&end,10);
    if(errno || *arg<'0' || *arg>'9' || *end) exit(2);
    return n;
}
static pp_scene *load(const char *dir, int i, int *layered) {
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
            if(b && fread(b,1,n,f)==(size_t)n && !pp_open(b,n,NULL,&s))
                *layered=(b[28]==1 && b[29]==2 && b[30]==3 && b[31]==255);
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
    uint32_t *ground=NULL;
    int result=1, needs_ground=0;
    for(int i=0;i<9;i++) {
        pp_scene_info info;
        int layered=0;
        s[i]=load(argv[1],i,&layered);
        if(i==0) needs_ground=layered;
        if(layered!=needs_ground) goto done;
        if(!s[i] || pp_describe(s[i],&info) || info.width!=W || info.height!=H ||
           info.hz!=60 || pp_create_renderer(s[i],&r[i])) {
            fprintf(stderr,"Invalid or missing 720p60 tile %d\n",i);
            goto done;
        }
        size_t start=i/3*H*STRIDE+i%3*W*4;
        tile[i]=(pp_target){(uint8_t *)frame+start,sizeof frame-start,STRIDE};
    }
    // RGB 010203 identifies the underlying painting on layered prints.
    if(needs_ground) {
        char path[4096];
        int n=snprintf(path,sizeof path,"%s/ground.rgba",argv[1]);
        if(n<0 || (size_t)n>=sizeof path) goto done;
        FILE *f=fopen(path,"rb");
        if(f) {
            ground=malloc(sizeof frame);
            int ok=ground && fread(ground,1,sizeof frame,f)==sizeof frame && fgetc(f)==EOF && !ferror(f);
            fclose(f);
            if(!ok) goto done;
        } else { fprintf(stderr,"Missing ground.rgba\n"); goto done; }
    }
    for(uint64_t j=0;j<count;j++) {
        pp_request q={first+j,{0,0,W,H},W,H,NULL,0};
        for(int i=0;i<9;i++) if(pp_render(r[i],&q,&tile[i],NULL)) goto done;
        if(ground) {
            for(size_t k=0;k<sizeof frame/4;k++)
                if(frame[k]==0xff030201u)frame[k]=ground[k];
        }
        if(fwrite(frame,1,sizeof frame,stdout)!=sizeof frame) goto done;
    }
    result=!!fflush(stdout);
done:
    free(ground);
    for(int i=0;i<9;i++) {
        if(r[i]) pp_destroy_renderer(r[i]);
        if(s[i]) pp_close(s[i]);
    }
    return result;
}
