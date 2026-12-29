#include "clocked.h"
#include <assert.h>
#include <errno.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void check(void) {
    const uint32_t bg=0xff000000, a=bg+1, b=bg+2, c=bg+3;
    uint32_t ctrl[142]={0x3142464c,1,1,60,2,3,2,bg,8,1,0,12,11,8,
        0,1,2,1,4,1,'a', [68]=1,2,3,0,1,1,'b',
        [122]=a,0,2,128,128,128, b,1,3,135,135,135,135, c,64,1,140,140};
    uint32_t group[]={0x31475053,3,3,0,2,3,1,0,31*4,1,54*4,2,65*4,
        0x31545053,3,1,60,bg,a,2,0,0,0,16,1,0,18,0,1,1,2,
        0x31545053,3,1,60,bg,b,3,0,0,0,19,1,0,21,2,0,23,2,3,1,2,0,1,
        0x31545053,3,1,60,bg,c,1,0,0,0,11};
    const size_t cn=140*4, gn=sizeof group;
    uint8_t *cbytes=(uint8_t*)ctrl,*gbytes=(uint8_t*)group;
    spt_clocked *plate=NULL;
    spt_limits policy=spt_defaults();
    policy.max_bytes=cn+gn-1;
    assert(spt_clocked_open(cbytes,cn,gbytes,gn,&policy,&plate)==PP_LIMIT && !plate);
    assert(spt_clocked_open(cbytes,cn,gbytes,SIZE_MAX,NULL,&plate)==PP_LIMIT && !plate);
    policy.max_bytes++;
    policy.page_keys=1;
    // A valid 1x1 program with a nonempty static layer is not a control.
    ctrl[139]=142;ctrl[141]=1;
    assert(spt_clocked_open(cbytes,sizeof ctrl,gbytes,gn,NULL,&plate)==PP_INVALID && !plate);
    ctrl[139]=140;
    const unsigned damaged[]={1,4,7,10,16,17,18,19,24,25,28};
    for(size_t i=0;i<sizeof damaged/sizeof *damaged;i++) {
        group[damaged[i]]^=1;
        assert(spt_clocked_open(cbytes,cn,gbytes,gn,NULL,&plate)!=PP_OK && !plate);
        group[damaged[i]]^=1;
    }
    ctrl[0]=0x3144464c;
    assert(spt_clocked_open(cbytes,cn,gbytes,gn,NULL,&plate)==PP_UNSUPPORTED && !plate);
    ctrl[0]=0x3142464c;
    uint8_t unaligned[sizeof ctrl+sizeof group+1];
    memcpy(unaligned+1,ctrl,cn);
    memcpy(unaligned+1+cn,group,gn);
    assert(spt_clocked_open(unaligned+1,cn,unaligned+1+cn,gn,&policy,&plate)==PP_OK);
    memset(unaligned,0,sizeof unaligned);
    pp_scene_info info;
    char name[49];
    assert(spt_clocked_describe(plate,&info)==PP_OK && info.width==3 && info.height==1 &&
           info.hz==60 && info.clocks==2 && info.layers==3 && info.events==2);
    assert(spt_clocked_event_name(plate,1,name)==PP_OK && !strcmp(name,"b"));
    assert(spt_clocked_event_name(plate,2,name)==PP_INVALID);
    pp_request q={0,{0,0,3,1},3,1,NULL,0};
    uint32_t frame[4]={0};
    pp_target dst={(uint8_t*)frame,sizeof frame,16};
    spt_observation o;
    for(uint64_t t=0;t<24;t++) {
        q.sample=t;
        uint64_t x=t%8, y=(8+11*t)%12;
        uint32_t expected[]={bg,bg,bg};
        expected[x/4]=a;
        expected[2-y/4]=b;
        assert(spt_clocked_draw(plate,&q,&dst,&o)==PP_OK);
        assert(!memcmp(expected,frame,sizeof expected) && !frame[3]);
        assert(o.events==(uint64_t)((x>=4 || x<2) | ((y>=8)<<1)));
        assert(o.next==t+1 && (o.layers&2) && !(o.layers&4));
    }
    pp_phase overrides[]={{0,0},{1,3}};
    q.sample=3;q.phases=overrides;q.phase_count=2;
    assert(spt_clocked_draw(plate,&q,&dst,&o)==PP_OK && o.next==4 &&
           o.layers==1 && o.edges==1 && !o.events && frame[0]==a && frame[1]==b);
    overrides[0]=(pp_phase){1,2};
    assert(spt_clocked_draw(plate,&q,&dst,&o)==PP_OK && !o.next && !o.layers &&
           !o.edges && o.events==1 && frame[0]==bg && frame[1]==b);
    q.phase_count=1;
    assert(spt_clocked_draw(plate,&q,&dst,&o)==PP_OK && o.next==4 && o.layers==2);
    q.sample=UINT64_MAX;
    assert(spt_clocked_draw(plate,&q,&dst,&o)==PP_OK && !o.next);
    q.sample--;
    assert(spt_clocked_draw(plate,&q,&dst,&o)==PP_OK && o.next==UINT64_MAX);
    overrides[0]=(pp_phase){1,0};
    frame[0]=9;o.events=77;
    assert(spt_clocked_draw(plate,&q,&dst,&o)==PP_INVALID && frame[0]==9 && o.events==77);
    q.phase_count=3;
    assert(spt_clocked_draw(plate,&q,&dst,&o)==PP_INVALID && frame[0]==9);
    q.phase_count=0;dst.capacity=11;
    assert(spt_clocked_draw(plate,&q,&dst,&o)==PP_LIMIT && frame[0]==9);
    spt_clocked_close(plate);
}

static void boundary(void) {
    // All 64 event bits, a 4096-pose final layer, a simultaneous wake
    // and a one-unit step at the largest legal clock denominator.
    uint32_t ctrl[9000]={0x3142464c,1,1,60,64,64,64,0xff000000};
    uint32_t group[14000]={0x31475053,64,64,0};
    uint32_t pos=8+3*64+54*64, at=4+3*64;
    for(uint32_t i=0;i<64;i++){
        uint32_t n=i==63?4096:2, ink=0xff000001+i;
        ctrl[8+3*i]=UINT32_MAX;
        ctrl[9+3*i]=1;
        ctrl[10+3*i]=UINT32_MAX/2;
        uint32_t event[]={i,0,1,1,2,3,'e','0'+i/10,'0'+i%10};
        memcpy(ctrl+8+3*64+54*i,event,sizeof event);
        ctrl[pos]=ink;ctrl[pos+1]=i;ctrl[pos+2]=n;
        for(uint32_t j=0;j<=n;j++)ctrl[pos+3+j]=pos+n+4;
        pos+=n+4;
        group[4+i]=n;
        group[4+64+2*i]=i;
        uint32_t header[]={0x31545053,1,1,60,ctrl[7],ink,n,0};
        memcpy(group+at,header,sizeof header);
        for(uint32_t j=0;j<n;j++){
            group[at+8+3*j]=j;
            group[at+10+3*j]=8+3*n+(j>=n/2?2:0);
        }
        at+=8+3*n;
        group[at++]=0;group[at++]=1;
        group[5+64+2*i]=4*at;
    }
    spt_clocked *plate=NULL;
    assert(spt_clocked_open((uint8_t*)ctrl,pos*4,(uint8_t*)group,at*4,NULL,&plate)==PP_OK);
    uint32_t pixel;
    pp_target dst={(uint8_t*)&pixel,4,4};
    pp_request q={0,{0,0,1,1},1,1,NULL,0};
    spt_observation o;
    char name[49];
    assert(spt_clocked_event_name(plate,63,name)==PP_OK && !strcmp(name,"e63"));
    assert(spt_clocked_draw(plate,&q,&dst,&o)==PP_OK && pixel==ctrl[7]);
    assert(o.events==UINT64_MAX && o.next==1 && o.edges==UINT64_MAX && o.layers==UINT64_MAX);
    pp_phase overrides[64]={{0,0}};
    overrides[63]=(pp_phase){UINT32_MAX/2+1,UINT32_MAX};
    q.phases=overrides;q.phase_count=64;
    assert(spt_clocked_draw(plate,&q,&dst,&o)==PP_OK && pixel==0xff000040);
    assert(o.events==INT64_MAX && o.next==1 && o.edges==INT64_MAX && o.layers==INT64_MAX);
    q.sample=1;q.phase_count=0;
    assert(spt_clocked_draw(plate,&q,&dst,&o)==PP_OK && !o.events && pixel==0xff000040);
    spt_clocked_close(plate);
}

static void still(void) {
    uint32_t ctrl[]={0x3142464c,1,1,1,0,1,0,0xff000000,0xff123456,64,1,13,13};
    uint32_t group[]={0x31475053,1,1,0,1,0,80,
        0x31545053,1,1,1,0xff000000,0xff123456,1,0,0,0,13,0,1};
    spt_clocked *plate=NULL;
    assert(spt_clocked_open((uint8_t*)ctrl,sizeof ctrl,(uint8_t*)group,sizeof group,NULL,&plate)==PP_OK);
    uint32_t pixel;
    pp_target dst={(uint8_t*)&pixel,4,4};
    pp_request q={0,{0,0,1,1},1,1,NULL,0};
    spt_observation o;
    assert(spt_clocked_draw(plate,&q,&dst,&o)==PP_OK && pixel==ctrl[8]);
    assert(!o.events && !o.next && !o.layers && !o.edges);
    spt_clocked_close(plate);
}

static uint64_t number(const char *text, uint64_t limit) {
    char *end;
    errno=0;
    uint64_t n=strtoull(text,&end,10);
    if(errno || *text<'0' || *text>'9' || *end || n>limit) exit(2);
    return n;
}

static uint8_t *load(const char *path,size_t *n,size_t cap) {
    FILE *f=fopen(path,"rb");
    if(!f || fseek(f,0,SEEK_END))exit(2);
    long size=ftell(f);
    if(size<0 || (size_t)size>cap) exit(2);
    rewind(f);
    *n=(size_t)size;
    uint8_t *buf=malloc(*n+1);
    if(!buf || fread(buf,1,*n,f)!=*n || fclose(f))exit(2);
    return buf;
}

int main(int argc,char **argv) {
    if(argc==1){check();boundary();still();return 0;}
    if(argc<4 || argc>132 || argc%2) return 2;
    size_t cn,gn;
    uint8_t *control=load(argv[1],&cn,67108864);
    uint8_t *group=load(argv[2],&gn,67108864-cn);
    spt_clocked *plate;
    pp_result result=spt_clocked_open(control,cn,group,gn,NULL,&plate);
    free(control);free(group);
    if(result!=PP_OK)return 1;
    pp_scene_info info;
    if(spt_clocked_describe(plate,&info)!=PP_OK)return 2;
    pp_phase phases[64];
    for(int i=4;i<argc;i+=2)
        phases[(i-4)/2]=(pp_phase){number(argv[i],UINT32_MAX),number(argv[i+1],UINT32_MAX)};
    uint32_t w=info.width,h=info.height;
    pp_request q={number(argv[3],UINT64_MAX),{0,0,w,h},w,h,phases,(uint32_t)(argc-4)/2};
    pp_target target={malloc(w*h*4),w*h*4,w*4};
    spt_observation o;
    result=spt_clocked_draw(plate,&q,&target,&o);
    spt_clocked_close(plate);
    if(result==PP_OK){
        fprintf(stderr,"%" PRIu64 " %" PRIu64 " %" PRIu64 " %" PRIu64 "\n",
                o.events,o.next,o.layers,o.edges);
        if(fwrite(target.rgba,1,target.capacity,stdout)!=target.capacity || fflush(stdout))result=PP_INTERNAL;
    }
    free(target.rgba);
    return result!=PP_OK;
}
