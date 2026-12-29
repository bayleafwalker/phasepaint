// Local comparison harness. The producer verifies PT01 before staging a run.
// Each invocation measures one format, with all nine renderers live together.
#define _POSIX_C_SOURCE 200809L
#include "clocked.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <time.h>
#include <errno.h>

enum { W=1280,H=720,STRIDE=3*W*4 };
static uint32_t frame[9*W*H];
static uint64_t now(void){
    struct timespec t;
    if(clock_gettime(CLOCK_MONOTONIC,&t))exit(2);
    return (uint64_t)t.tv_sec*1000000000+t.tv_nsec;
}
static uint8_t *read_blob(const char *dir,int i,const char *suffix,size_t *size){
    char path[4096];
    int n=snprintf(path,sizeof path,"%s/%d.%s",dir,i,suffix);
    if(n<0||(size_t)n>=sizeof path)exit(2);
    FILE *f=fopen(path,"rb");
    if(!f||fseek(f,0,SEEK_END))exit(2);
    long len=ftell(f);
    if(len<=0||len>64*1024*1024)exit(2);
    rewind(f);
    uint8_t *b=malloc(len);
    if(!b||fread(b,1,len,f)!=(size_t)len)exit(2);
    fclose(f);
    *size=(size_t)len;
    return b;
}
static uint64_t sample(const char *s){
    errno=0;
    char *end;
    uint64_t t=strtoull(s,&end,10);
    if(*s<'0'||*s>'9'||*end||errno)exit(2);
    return t;
}
int main(int argc,char **argv){
    if(argc<6)return 2;
    int sparse=!strcmp(argv[3],"clocked"),ground=!strcmp(argv[4],"ground");
    if((!sparse&&strcmp(argv[3],"source"))||(!ground&&strcmp(argv[4],"flat")))return 2;
    pp_scene *scene[9]={0};
    pp_renderer *r[9]={0};
    spt_clocked *plate[9]={0};
    pp_target tile[9];
    if(ground){
        char path[4096];
        int n=snprintf(path,sizeof path,"%s/ground.rgba",argv[1]);
        if(n<0||(size_t)n>=sizeof path)return 2;
        FILE *f=fopen(path,"rb");
        if(!f||fread(frame,1,sizeof frame,f)!=sizeof frame||fgetc(f)!=EOF)return 2;
        fclose(f);
    }
    for(int i=0;i<9;i++){
        size_t pos=i/3*H*STRIDE+i%3*W*4,a,b;
        tile[i]=(pp_target){(uint8_t*)frame+pos,sizeof frame-pos,STRIDE};
        pp_scene_info info;
        if(sparse){
            uint8_t *c=read_blob(argv[2],i,"ctl",&a),*g=read_blob(argv[2],i,"spg",&b);
            if(spt_clocked_open(c,a,g,b,NULL,&plate[i])||spt_clocked_describe(plate[i],&info))return 1;
            free(c);free(g);
        }else{
            uint8_t *p=read_blob(argv[1],i,"lfb",&a);
            if(pp_open(p,a,NULL,&scene[i])||pp_describe(scene[i],&info)||pp_create_renderer(scene[i],&r[i]))return 1;
            free(p);
        }
        if(info.width!=W||info.height!=H||info.hz!=60)return 1;
        if(ground&&(sparse?spt_clocked_ground(plate[i],&tile[i]):pp_set_ground(r[i],&tile[i])))return 1;
    }
    for(int j=5;j<argc;j++){
        pp_request q={sample(argv[j]),{0,0,W,H},W,H,NULL,0};
        spt_observation o;
        uint64_t begin=now();
        for(int i=0;i<9;i++){
            if(sparse?spt_clocked_draw(plate[i],&q,&tile[i],&o):pp_render(r[i],&q,&tile[i],NULL))return 1;
        }
        fprintf(stderr,"%llu\n",(unsigned long long)(now()-begin));
        if(fwrite(frame,1,sizeof frame,stdout)!=sizeof frame)return 1;
    }
    // Linux ru_maxrss may include the launching Node process at fork.
    // Read the high-water mark of this executable's current address space.
    FILE *status=fopen("/proc/self/status","r");
    long peak=0;
    if(status){
        char line[256];
        while(fgets(line,sizeof line,status))
            if(sscanf(line,"VmHWM: %ld kB",&peak)==1)break;
        fclose(status);
    }
    fprintf(stderr,"%ld\n",peak);
    for(int i=0;i<9;i++){
        spt_clocked_close(plate[i]);
        pp_destroy_renderer(r[i]);pp_close(scene[i]);
    }
    return !!fflush(stdout);
}
