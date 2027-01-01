#include "request.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void check_failure(uint8_t *wire, size_t n) {
    pp_backup_member items[128], before[128];
    size_t count=777;
    memset(items,0xa5,sizeof items);
    memcpy(before,items,sizeof items);
    uint8_t *copy=malloc(n);
    assert(copy);
    memcpy(copy,wire,n);
    assert(pp_backup_open(wire,n,NULL,items,128,&count)==PP_INVALID);
    assert(count==777 && !memcmp(items,before,sizeof items));
    assert(pp_backup_advance(wire,n,NULL,42)==PP_INVALID);
    assert(!memcmp(copy,wire,n));
    free(copy);
}

int main(int argc, char **argv) {
    assert(argc==3);
    FILE *f=fopen(argv[1],"rb");
    assert(f && !fseek(f,0,SEEK_END));
    long length=ftell(f);
    assert(length>0 && length<=PP_BACKUP_BYTES);
    size_t n=(size_t)length, count=777;
    rewind(f);
    uint8_t *wire=malloc(n+1);
    assert(wire && fread(wire,1,n,f)==n);
    fclose(f);
    size_t expected=strtoul(argv[2],NULL,10);
    assert(expected && expected<=128);
    pp_backup_member items[128];
    assert(pp_backup_open(wire,n,NULL,items,expected-1,&count)==PP_LIMIT && count==777);
    pp_limits tiny={1,1};
    assert(pp_backup_open(wire,n,&tiny,items,128,&count)!=PP_OK && count==777);
    assert(!pp_backup_open(wire,n,NULL,items,expected,&count) && count==expected);
    for (size_t i=0;i<count;i++) {
        assert(items[i].painting>=wire && items[i].painting+items[i].painting_size<=wire+n);
        assert(items[i].recording>=wire && items[i].recording+items[i].recording_size<=wire+n);
    }
    wire[n]=0;
    check_failure(wire,n+1);
    check_failure(wire,n-1);
    for (size_t pos=0;pos<41;pos++) {
        wire[pos]^=1;
        check_failure(wire,n);
        wire[pos]^=1;
    }
    for (size_t pos=n-22;pos<n;pos++) {
        wire[pos]^=1;
        check_failure(wire,n);
        wire[pos]^=1;
    }
    assert(!pp_backup_advance(wire,n,NULL,UINT64_MAX));
    assert(!pp_backup_open(wire,n,NULL,items,128,&count));
    for (size_t i=0;i<count;i++) assert(items[i].us==UINT64_MAX);
    free(wire);
    return 0;
}
