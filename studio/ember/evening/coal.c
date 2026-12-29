// Headless RGBA oracle. Read the original uncompressed Blood programs.
#include "abi.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
enum { N=3840*2160, CELLS=960*540, MAP=CELLS*4 };
static uint32_t base[N],frame[N];
static uint32_t light[CELLS],scratch[CELLS];
static unsigned char owners[CELLS+12];
static unsigned char fuel[4+128+MAP+4];

static unsigned checksum(const void *p,size_t n){
    uint32_t table[256],v=~0u;
    for(unsigned i=0;i<256;i++){
        uint32_t r=i;
        for(int j=0;j<8;j++)r=(r>>1)^((r&1)?0xedb88320u:0);
        table[i]=r;
    }
    const unsigned char *b=p;
    while(n--)v=table[(v^*b++)&255]^(v>>8);
    return ~v;
}
static void read_exact(const char *file,void *dst,size_t bytes){
    FILE *f=fopen(file,"rb");
    if(!f||fread(dst,1,bytes,f)!=bytes||fgetc(f)!=EOF||ferror(f)||fclose(f))exit(2);
}
int main(int argc,char **argv){
    if(argc!=4 && (argc!=5 || strcmp(argv[4],"--light")))return 2;
    int local=!strncmp(argv[3],"#v2.",4);
    if(argc==5&&!local)return 2;
    uint32_t d[32],sum;
    char path[4096];
    if(snprintf(path,sizeof path,"%s/edition.pt",argv[1])>=(int)sizeof path)return 2;
    read_exact(path,d,sizeof d);
    read_exact(argv[2],fuel,sizeof fuel);
    memcpy(&sum,fuel+sizeof fuel-4,4);
    if(memcmp(fuel,"FC01",4)||memcmp(fuel+4,d,128)||checksum(fuel,sizeof fuel-4)!=sum||
       d[0]!=0x31305450u||d[1]||d[2]||d[3]||checksum(d,124)!=d[31])return 2;
    if(local){
        const char *slash=strrchr(argv[2],'/');
        size_t len=slash?(size_t)(slash+1-argv[2]):0;
        if(len+sizeof "owners.bin">sizeof path)return 2;
        memcpy(path,argv[2],len);
        memcpy(path+len,"owners.bin",sizeof "owners.bin");
        read_exact(path,owners,sizeof owners);
        if(memcmp(owners,"OW01",4)||memcmp(owners+4,&sum,4))return 2;
        memcpy(&sum,owners+CELLS+8,4);
        if(checksum(owners,CELLS+8)!=sum)return 2;
    }
    uint32_t request[15]={0};
    if(!hearth_request((const uint8_t *)argv[3],strlen(argv[3]),sum,request,local?15:6))return 2;
    unsigned sample=request[0],age=request[1]==10801?sample/60:request[1];
    unsigned drop=request[2],ember=request[3],glow=request[4],sparks=request[5];
    if(local&&!hearth_light(fuel+132,MAP,owners+8,CELLS,request+6,9,light,CELLS,scratch,CELLS,age,drop,ember,glow,0,960,0,540))return 2;
    if(argc==5)return fwrite(light,sizeof light,1,stdout)!=1||fflush(stdout);
    uint32_t *data[9];
    uint64_t table[9][129]={0};
    size_t total=0;
    for(unsigned i=0;i<9;i++){
        size_t bytes=d[4+3*i];
        total+=bytes;
        if(bytes<32||bytes%4||bytes>(32u<<20)||total>(192u<<20))return 2;
        if(snprintf(path,sizeof path,"%s/%u.lfb",argv[1],i)>=(int)sizeof path)return 2;
        data[i]=malloc(bytes);
        if(!data[i])return 2;
        read_exact(path,data[i],bytes);
        if(!program_index(data[i],bytes/4,table[i],129)||checksum(data[i],bytes)!=d[5+3*i]||
           !hearth_plate(data[i],bytes/4,table[i],129,base,N,i))return 2;
    }
    if(!hearth_band(base,N,fuel+132,MAP,frame,N,age,0,4320,drop,ember,glow,owners+8,CELLS,request+6,local?9:0,light,CELLS,0,960,0,540))return 2;
    for(unsigned i=0;i<9;i++){
        if(!hearth_flame(data[i],d[4+3*i]/4,table[i],129,frame,N,i,sample,age,sparks,0,960,0,540))return 2;
        free(data[i]);
    }
    return fwrite(frame,sizeof frame,1,stdout)!=1||fflush(stdout);
}
