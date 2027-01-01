// One archive per process. Track direct SDK heap separately from input.
#define _POSIX_C_SOURCE 200809L
#include "request.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <time.h>
#include "trace-heap.h"

static double ms(clockid_t id) {
    struct timespec t;
    assert(!clock_gettime(id,&t));
    return t.tv_sec*1000.0+t.tv_nsec/1e6;
}
static int compare(const void *a,const void *b) {
    double x=*(const double *)a,y=*(const double *)b;
    return (x>y)-(x<y);
}
int main(int argc,char **argv) {
    assert(argc==4);
    FILE *f=fopen(argv[1],"rb");
    assert(f && !fseek(f,0,SEEK_END));
    long length=ftell(f);
    assert(length>0 && length<=PP_BACKUP_BYTES);
    rewind(f);
    size_t n=(size_t)length, count=strtoul(argv[2],NULL,10);
    uint8_t *wire=malloc(n);
    assert(wire && fread(wire,1,n,f)==n);
    fclose(f);
    pp_backup_member items[128];
    enum { RUNS=5 };
    double cpu[RUNS],wall[RUNS];
    size_t high=0,allocs=0;
    for (unsigned i=0;i<RUNS;i++) {
        size_t rows=0;
        peak=used;
        calls=0;
        double start=ms(CLOCK_MONOTONIC), c=ms(CLOCK_PROCESS_CPUTIME_ID);
        assert(!pp_backup_open(wire,n,NULL,items,128,&rows));
        cpu[i]=ms(CLOCK_PROCESS_CPUTIME_ID)-c;
        wall[i]=ms(CLOCK_MONOTONIC)-start;
        assert(rows==count && used==n);
        if (peak-n>high) high=peak-n;
        if (calls>allocs) allocs=calls;
        for (size_t j=0;j<rows;j++) {
            assert(items[j].us==j*1001);
            assert(strtoul(items[j].key,NULL,10)==j);
        }
    }
    qsort(cpu,RUNS,sizeof *cpu,compare);
    qsort(wall,RUNS,sizeof *wall,compare);
    // Linux getrusage may include the launching Node process at fork.
    // VmHWM belongs to this executable's address space.
    FILE *status=fopen("/proc/self/status","r");
    long hwm=0;
    char line[256];
    assert(status);
    while (fgets(line,sizeof line,status))
        if (sscanf(line,"VmHWM: %ld kB",&hwm)==1) break;
    fclose(status);
    assert(hwm>0);
    printf("%s %zu %zu %.3f %.3f %zu %zu %ld\n",argv[3],count,n,cpu[RUNS/2],wall[RUNS/2],
           high,allocs,hwm);
    free(wire);
    assert(!used);
    return 0;
}
