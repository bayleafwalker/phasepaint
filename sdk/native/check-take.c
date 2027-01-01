#include "request.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <inttypes.h>

static uint8_t *read_all(const char *path, size_t *size) {
    FILE *f=fopen(path,"rb");
    assert(f && !fseek(f,0,SEEK_END));
    long length=ftell(f);
    assert(length>0 && length<=36*1024*1024);
    *size=(size_t)length;
    rewind(f);
    uint8_t *p=malloc(*size);
    assert(p && fread(p,1,*size,f)==*size);
    fclose(f);
    return p;
}

int main(int argc, char **argv) {
    assert(argc>=4);
    size_t n;
    uint8_t *wire=read_all(argv[1],&n);
    pp_scene *scene;
    pp_edition edition;
    pp_scene_info info;
    assert(!pp_open_edition(wire,n,n,NULL,NULL,&edition,&scene));
    free(wire);
    assert(!pp_describe(scene,&info));
    pp_take take;
    wire=read_all(argv[2],&n);
    assert(!pp_open_take(&edition,info.hz,wire,n,&take));
    for (int i=3;i<argc;i++) {
        uint64_t us=strtoull(argv[i],NULL,10), visual, all;
        uint8_t mark[PP_TAKE_MARK_BYTES];
        uint64_t position=~us;
        assert(pp_save_take_mark(&take,us,mark,sizeof mark-1)==PP_INVALID);
        assert(!pp_save_take_mark(&take,us,mark,sizeof mark));
        assert(pp_restore_take_mark(&take,mark,sizeof mark-1,&position)==PP_INVALID);
        for (size_t j=0;j<sizeof mark;j++) {
            mark[j]^=1;
            assert(pp_restore_take_mark(&take,mark,sizeof mark,&position)==PP_INVALID);
            assert(position==~us);
            mark[j]^=1;
        }
        assert(!pp_restore_take_mark(&take,mark,sizeof mark,&position));
        assert(position==us);
        pp_request q;
        pp_phase storage[64];
        assert(!pp_take_at(&take,us,storage,&q));
        assert(!pp_take_next(&take,scene,us,1,&all));
        assert(!pp_take_next(&take,scene,us,0,&visual));
        assert(pp_take_next(&take,scene,us,2,&visual)==PP_INVALID);
        printf("%" PRIu64 " %" PRIu64 " %" PRIu64 "\n",q.sample,all,visual);
    }
    free(wire);
    pp_close(scene);
}
