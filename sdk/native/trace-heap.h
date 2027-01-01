static struct allocation { void *p; size_t bytes; } live[256];
static size_t used, peak, calls, reallocs;
static unsigned fail, shrink;
void *__real_malloc(size_t);
void *__real_calloc(size_t,size_t);
void *__real_realloc(void *,size_t);
void __real_free(void *);

static size_t slot(void *p) {
    for(size_t i=0;i<256;i++)if(live[i].p==p)return i;
    abort();
}
static void *track(void *p,size_t n) {
    if(p){
        live[slot(NULL)]=(struct allocation){p,n};
        used+=n;
        if(used>peak)peak=used;
    }
    return p;
}
static int deny(void) {
    calls++;
    return fail && --fail==0;
}
void *__wrap_malloc(size_t n) {return deny()?NULL:track(__real_malloc(n),n);}
void *__wrap_calloc(size_t n,size_t m) {return deny()?NULL:track(__real_calloc(n,m),n*m);}
void __wrap_free(void *p) {
    if(p){
        size_t i=slot(p);
        used-=live[i].bytes;
        live[i]=(struct allocation){0};
    }
    __real_free(p);
}
void *__wrap_realloc(void *p,size_t n) {
    reallocs++;
    size_t i=slot(p);
    if(p && shrink && n<live[i].bytes){shrink--;return NULL;}
    void *next=__real_realloc(p,n);
    if(next && p){used-=live[i].bytes;live[i]=(struct allocation){0};}
    return track(next,n);
}
