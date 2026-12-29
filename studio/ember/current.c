// Sweep one synchronized shutter through the native 4K shot. All smoothing
// and pitch decisions happen before the 1280 × 720 storage boundaries.
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
enum {W=3840,H=2160,N=W*H, FRAMES=720,CHANNELS=4,SHADES=7};
static unsigned char raw[N],smooth[N],aux[N],floor_map[N],stills[N],band[N];
static uint16_t scratch[N];
static const int periods[]={225,240,180,200};
static unsigned char shade[256];
static void exposure(const unsigned char *in,unsigned char *out,int r){
    const int d=2*r+1;
    for(int y=0;y<H;y++){
        const unsigned char *a=in+y*W;
        uint16_t *b=scratch+y*W;
        unsigned s=0;
        for(int x=0;x<d;x++)s+=a[x];
        for(int x=0;x<=r;x++)b[x]=s;
        for(int x=r+1;x<W-r;x++){s+=a[x+r]-a[x-r-1];b[x]=s;}
        for(int x=W-r;x<W;x++)b[x]=s;
    }
    unsigned sums[W]={0};
    for(int y=0;y<d;y++)for(int x=0;x<W;x++)sums[x]+=scratch[y*W+x];
    for(int y=0;y<H;y++){
        if(y>r&&y<H-r)for(int x=0;x<W;x++)sums[x]+=scratch[(y+r)*W+x]-scratch[(y-r-1)*W+x];
        for(int x=0;x<W;x++)out[y*W+x]=(sums[x]+d*d/2)/(d*d);
    }
}
static void read_frame(int t){
    if(fseek(stdin,(long)t*N,SEEK_SET)||fread(raw,1,N,stdin)!=N)exit(2);
    exposure(raw,aux,11);
    exposure(aux,smooth,11);
}
int main(int argc,char **argv){
    if(argc==1){
        for(int t=0;t<FRAMES;t+=36){read_frame(t);if(fwrite(smooth,1,N,stdout)!=N)return 2;}
        return 0;
    }
    if(argc!=6)return 2;
    int start[CHANNELS];
    for(int i=0;i<CHANNELS;i++){
        start[i]=atoi(argv[i+2]);
        if(start[i]<0||start[i]+periods[i]>FRAMES)return 2;
    }
    if(!strcmp(argv[1],"search")){
        for(int t=0;t<FRAMES;t++){
            if(fread(raw,1,N,stdin)!=N)return 2;
            for(int y=0;y<H;y+=24)for(int x=0;x<W;x+=24){
                unsigned s=0;
                for(int v=0;v<24;v+=3)for(int u=0;u<24;u+=3)s+=raw[(y+v)*W+x+u];
                putchar((s+32)/64);
            }
        }
        return 0;
    }
    const char *path=argv[1];
    FILE *f=fopen(path,"rb");if(!f)return 2;
    if(fread(floor_map,1,N,f)!=N||fread(stills,1,N,f)!=N||fread(band,1,N,f)!=N)return 2;
    fclose(f);
    for(int a=0;a<256;a++)shade[a]=1+(a>=102)+(a>=126)+(a>=153)+(a>=181)+(a>=205)+(a>=224);
    for(int t=0;t<FRAMES;t++){
        int active=0;
        for(int c=0;c<CHANNELS;c++)active|=t>=start[c]&&t<start[c]+periods[c];
        if(!active)continue;
        read_frame(t);
        for(int c=0;c<CHANNELS;c++){
            if(t<start[c]||t>=start[c]+periods[c])continue;
            // Each run carries the world-space beginning and exclusive end,
            // source clock, pose index and ink. Split only at tile edges.
            for(int y=0;y<H;y++){
                const int lo=y*W,hi=lo+W;
                int a=0,last=0;
                for(int i=lo;i<=hi;i++){
                    int k=0;
                    if(i<hi&&band[i]==c&&smooth[i]>floor_map[i]&&stills[i]!=shade[smooth[i]])k=shade[smooth[i]];
                    if(k==last)continue;
                    if(last){
                        uint32_t v[3]={(unsigned)a,(unsigned)i,(unsigned)((c<<16)|last<<8|(t-start[c]))};
                        if(fwrite(v,sizeof(*v),3,stdout)!=3)return 2;
                    }
                    a=i;last=k;
                }
            }
        }
    }
    return fflush(stdout)!=0;
}
