// Feed a raw RGBA loop. Inspect every neighbour edge on every transition,
// including the seam. These measurements locate candidates for visual review.
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#ifdef REVIEW
#include <zlib.h>
static uint32_t checksums[384];
#endif
#include <string.h>
enum { W=1720,H=720,N=W*H,T=384 };
typedef struct { uint8_t r,g,b,a; } Pixel;
static Pixel first[N], second[N], buf[3][N];
static int16_t delta[N];
static uint8_t peak[N];
static int vertical[W], longest, lx, ly, frame, axis;
static long long isolated, steps[T];
static int lum(Pixel a) { return (a.r*3+a.g*6+a.b)/10; }
static void measure(const Pixel *a,const Pixel *b,const Pixel *c,int t) {
    for(int i=0;i<N;i++) {
        int d=lum(b[i])-lum(a[i]);
        delta[i]=d;
        int m=abs(b[i].r-a[i].r)+abs(b[i].g-a[i].g)+abs(b[i].b-a[i].b);
        if(peak[i]<(m+2)/3) peak[i]=(m+2)/3;
        steps[t]+=m;
    }
    memset(vertical,0,sizeof vertical);
    for(int y=0;y<H;y++){
        int horizontal=0;
        for(int x=0;x<W;x++){
            int i=W*y+x, d=delta[i];
            if(x && abs(d-delta[i-1])>=28)vertical[x]++;
            else vertical[x]=0;
            if(y && abs(d-delta[i-W])>=28)horizontal++;
            else horizontal=0;
            if(horizontal>longest || vertical[x]>longest){
                axis=horizontal>vertical[x];
                longest=axis?horizontal:vertical[x]; lx=x; ly=y; frame=t;
            }
            if(abs(d)>45 && x && x<W-1 && y && y<H-1 &&
               abs(delta[i-1])+abs(delta[i+1])+abs(delta[i-W])+abs(delta[i+W])<12 &&
               abs(lum(a[i])-lum(c[i]))<5)isolated++;
        }
    }
}
int main(int argc,char **argv){
    int report=argc>1 && !strcmp(argv[1],"--report");
    int fault=argc>1 && !strcmp(argv[argc-1],"--inject-fault");
    for(int t=0;t<T+2;t++){
        Pixel *next=buf[t%3];
        if(t<T){
            if(fread(next,sizeof(Pixel),N,stdin)!=N)return 2;
#ifdef REVIEW
            if(report)checksums[t]=crc32(0,(const Bytef*)next,sizeof first);
#endif
            if(t==0)memcpy(first,next,sizeof first);
            if(t==1)memcpy(second,next,sizeof second);
            if(t==16 && fault)for(int x=0;x<W;x++)next[W*80+x]=lum(next[W*80+x])<128?
                (Pixel){255,255,255,255}:(Pixel){0,0,0,255};
        }else memcpy(next,t==T?first:second,sizeof first);
        if(t>=2)measure(buf[(t-2)%3],buf[(t-1)%3],next,(t-1)%T);
    }
    if(getchar()!=EOF || ferror(stdin))return 2;
    int changed=0, visible=0, worst=0;
    for(int i=0;i<N;i++){changed+=peak[i]>0;visible+=peak[i]>=10;}
    long long total=0;
    for(int t=0;t<T;t++){total+=steps[t];if(steps[t]>steps[worst])worst=t;}
    if(report){
        FILE *map=fopen("peak.raw","wb");
        if(!map || fwrite(peak,1,N,map)!=N || fclose(map))return 2;
        printf("{\"active\":%d,\"visible\":%d,\"isolated\":%lld,"
               "\"edge\":{\"length\":%d,\"x\":%d,\"y\":%d,\"tick\":%d,\"horizontal\":%d},"
               "\"peakTick\":%d,\"rgbSteps\":[",changed,visible,isolated,longest,lx,ly,frame,axis,worst);
        for(int i=0;i<T;i++)printf("%s%lld",i?",":"",steps[i]);
#ifdef REVIEW
        printf("],\"frameCRC32\":[");
        for(int i=0;i<T;i++)printf("%s%u",i?",":"",checksums[i]);
#endif
        puts("]}");
    } else printf("active %d/%d, RGB change >=10 at %d, isolated returns %lld, longest %s boundary %d ending (%d,%d) tick %d, peak tick %d %.2fx, wrap %.2fx\n",
        changed,N,visible,isolated,axis?"horizontal":"vertical",longest,lx,ly,frame,worst,
        total?steps[worst]*384.0/total:0,total?steps[0]*384.0/total:0);
    return !total || longest>=96 || steps[0]*T>total*4;
}
