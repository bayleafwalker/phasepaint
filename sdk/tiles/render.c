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
static uint32_t crc(const void *src,size_t bytes) {
    uint32_t lut[256];
    for(uint32_t i=0;i<256;i++){
        uint32_t t=i;
        for(int j=0;j<8;j++) t=(t>>1)^((t&1)?0xedb88320u:0);
        lut[i]=t;
    }
    const uint8_t *p=src;
    uint32_t n=~0u;
    for(size_t i=0;i<bytes;i++) n=lut[(n^p[i])&255]^(n>>8);
    return ~n;
}
static int read_asset(const char *dir,const char *name,void *buf,size_t len) {
    char path[4096];
    int n=snprintf(path,sizeof path,"%s/%s",dir,name);
    if(n<0 || (size_t)n>=sizeof path) return 0;
    FILE *f=fopen(path,"rb");
    if(!f) return 0;
    int ok=fread(buf,1,len,f)==len && fgetc(f)==EOF && !ferror(f);
    fclose(f);
    return ok;
}
static int preflight(const char *dir,uint32_t *d){
    if(!read_asset(dir,"edition.pt",d,128) || d[0]!=0x31305450u ||
       d[1]>1 || (!d[1]&&(d[2]||d[3])) || d[31]!=crc(d,124)) return 0;
    size_t bytes=d[1]*sizeof frame, largest=0;
    for(int i=0;i<9;i++){
        size_t n=d[4+3*i];
        if(n<32||n>33554432||n%4) return 0;
        bytes+=n;
        if(n>largest) largest=n;
    }
    if(bytes>192u*1024*1024) return 0;
    // One copy in the scene, one held ground, two RGBA frames, one input
    // scratch buffer. Reserve 4 KiB per ABI scene/renderer header pair.
    size_t peak=bytes+2*sizeof frame+9*4096+largest;
    const char *limit=getenv("PP_TILE_BUDGET");
    if(limit && peak>number(limit)) {
        fprintf(stderr,"Tile working memory exceeds budget (%zu bytes required)\n",peak);
        return -1;
    }
    return 1;
}
static pp_scene *load(const char *dir,int i,const uint32_t *d){
    char name[]="0.lfb";
    name[0]+=(char)i;
    size_t n=d[4+3*i];
    uint8_t *b=malloc(n);
    pp_scene *s=NULL;
    if(b && read_asset(dir,name,b,n) && crc(b,n)==d[5+3*i] &&
       pp_open(b,n,NULL,&s)!=PP_OK) s=NULL;
    free(b);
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
    uint32_t d[32];
    int valid=preflight(argv[1],d);
    if(valid<=0) {
        if(!valid) fprintf(stderr,"Invalid or missing edition.pt\n");
        return 1;
    }
    if(d[1] && (!read_asset(argv[1],"ground.rgba",frame,sizeof frame)||crc(frame,sizeof frame)!=d[2])){
        fprintf(stderr,"Missing or mismatched ground\n");
        return 1;
    }
    for(int i=0;i<9;i++) {
        pp_scene_info info;
        s[i]=load(argv[1],i,d);
        if(!s[i] || pp_describe(s[i],&info) || info.width!=W || info.height!=H ||
           info.hz!=60 || pp_create_renderer(s[i],&r[i])) {
            fprintf(stderr,"Invalid or missing 720p60 tile %d\n",i);
            goto done;
        }
        size_t start=i/3*H*STRIDE+i%3*W*4;
        tile[i]=(pp_target){(uint8_t *)frame+start,sizeof frame-start,STRIDE};
        if(d[1] && pp_set_ground(r[i],&tile[i])) goto done;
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
