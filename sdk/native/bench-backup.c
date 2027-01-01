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
static void first_frame(const pp_backup_member *m) {
    pp_edition edition;
    pp_scene *scene=NULL;
    pp_scene_info info;
    pp_take take;
    pp_request req;
    pp_phase storage[64];
    pp_renderer *r=NULL;
    uint8_t rgba[96*48*4];
    pp_target dst={rgba,sizeof rgba,96*4};
    assert(!pp_open_edition(m->painting,m->painting_size,m->painting_size,NULL,NULL,&edition,&scene));
    assert(!pp_describe(scene,&info));
    assert(!pp_open_take(&edition,info.hz,m->recording,m->recording_size,&take));
    assert(!pp_take_at(&take,m->us,storage,&req));
    assert(req.output_width==96 && req.output_height==48);
    pp_result rc=pp_create_indexed_view(scene,96*48,&r);
    if (rc==PP_UNSUPPORTED) rc=pp_create_layer_view(scene,96*48,&r);
    if (rc==PP_UNSUPPORTED) rc=pp_create_renderer(scene,&r);
    assert(!rc);
    uint64_t events;
    assert(!pp_render(r,&req,&dst,&events));
    pp_destroy_renderer(r);
    pp_close(scene);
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
    assert(wire);
    pp_backup_member items[128];
    enum { RUNS=5 };
    double cpu[RUNS],wall[RUNS],frame_cpu[RUNS],frame_wall[RUNS];
    size_t high=0,allocs=0;
    for (unsigned i=0;i<RUNS;i++) {
        size_t rows=0;
        double begin=ms(CLOCK_MONOTONIC), process=ms(CLOCK_PROCESS_CPUTIME_ID);
        rewind(f);
        assert(fread(wire,1,n,f)==n);
        peak=used;
        calls=0;
        double start=ms(CLOCK_MONOTONIC), c=ms(CLOCK_PROCESS_CPUTIME_ID);
        assert(!pp_backup_open(wire,n,NULL,items,128,&rows));
        cpu[i]=ms(CLOCK_PROCESS_CPUTIME_ID)-c;
        wall[i]=ms(CLOCK_MONOTONIC)-start;
        assert(rows==count && used==n);
        if (peak-n>high) high=peak-n;
        if (calls>allocs) allocs=calls;
        first_frame(items);
        frame_cpu[i]=ms(CLOCK_PROCESS_CPUTIME_ID)-process;
        frame_wall[i]=ms(CLOCK_MONOTONIC)-begin;
        assert(used==n);
        for (size_t j=0;j<rows;j++) {
            assert(items[j].us==j*1001);
            assert(strtoul(items[j].key,NULL,10)==j);
        }
    }
    fclose(f);
    qsort(frame_cpu,RUNS,sizeof *frame_cpu,compare);
    qsort(frame_wall,RUNS,sizeof *frame_wall,compare);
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
    printf("%s %zu %zu %.3f %.3f %zu %zu %ld %.3f %.3f\n",argv[3],count,n,cpu[RUNS/2],wall[RUNS/2],
           high,allocs,hwm,frame_cpu[RUNS/2],frame_wall[RUNS/2]);
    free(wire);
    assert(!used);
    return 0;
}
