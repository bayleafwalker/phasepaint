#define _POSIX_C_SOURCE 200809L
#include "phasepaint.h"
#ifndef PP_DECODED_ONLY
#include "request.h"
#include "panorama.h"
#include <string.h>
#endif
#include <stdio.h>
#include <stdlib.h>
#include <errno.h>
#ifndef PP_DECODED_ONLY
#include "collection.h"
#endif
#include <inttypes.h>

static pp_result for_grid(pp_scene *s, const pp_request *req, pp_renderer **r) {
    uint32_t w=req->output_width, h=req->output_height;
    // A one-shot host knows its output size before allocating scratch.
    pp_result result = PP_UNSUPPORTED;
    uint32_t cols=req->world.width<w ? req->world.width : w;
    uint32_t rows=req->world.height<h ? req->world.height : h;
    if (cols && rows && cols*rows<=131072)
        result = pp_create_indexed_grid(s,w*h,cols*rows,r);
    if (result == PP_UNSUPPORTED) result = pp_create_layer_view(s, w*h, r);
    if (result == PP_UNSUPPORTED) result = pp_create_renderer(s, r);
    return result;
}

static int bounded_file(const char *path, int replay, uint8_t **data, size_t *length, long max) {
    FILE *f = fopen(path,"rb");
    if (!f) return replay ? 1 : 2;
    if (fseek(f,0,SEEK_END)) { fclose(f); return replay ? 1 : 2; }
    long n = ftell(f);
    if (n < 0) { fclose(f); return 1; }
    if (n<32 || n>max) { fclose(f); return replay ? 3 : 2; }
    rewind(f);
    uint8_t *bytes = malloc(n);
    if (!bytes || fread(bytes,1,n,f)!=(size_t)n) {
        free(bytes);
        fclose(f);
        return 1;
    }
    fclose(f);
    *data = bytes;
    *length = n;
    return 0;
}
static int read_file(const char *path, int replay, uint8_t **data, size_t *length) {
    return bounded_file(path,replay,data,length,36*1024*1024);
}

#ifndef PP_DECODED_ONLY

// A slot owns the phase array borrowed by its request. Keep slots at
// stable addresses even when the most recently used member changes.
typedef struct {
    pp_scene *scene;
    pp_renderer *renderer;
    pp_scene_info info;
    pp_edition edition;
    pp_phase storage[64];
    pp_request q;
    member *source;
} slot;

static void release_slot(slot *v) {
    if (v->renderer) pp_destroy_renderer(v->renderer);
    if (v->scene) pp_close(v->scene);
    *v=(slot){0};
}

static pp_result activate(slot *v, member *m, uint32_t limit) {
    if (v->source==m) return PP_OK;
    release_slot(v);
    if (!m->wire) return PP_INVALID;
    pp_result rc=pp_open_edition(m->wire,m->bytes,m->bytes,NULL,NULL,&v->edition,&v->scene);
    if (rc) return rc;
    if (pp_describe(v->scene,&v->info)) return PP_INTERNAL;
    if (pp_restore_request(&v->edition,m->view,m->length,v->storage,&v->q) ||
        (uint64_t)v->q.output_width*v->q.output_height>limit) return PP_INVALID;
    rc=for_grid(v->scene,&v->q,&v->renderer);
    if (!rc) v->source=m;
    return rc;
}

static void discard_target(pp_target *dst) {
    free(dst->rgba);
    *dst=(pp_target){0};
}

static pp_result collection_frame(slot *v, member *m, uint32_t limit, uint64_t sample,
                                  pp_target *dst, uint64_t *events) {
    pp_result rc=activate(v,m,limit);
    if (rc) return rc;
    size_t bytes=4*v->q.output_width*v->q.output_height;
    if (bytes>dst->capacity) {
        discard_target(dst);
        dst->rgba=malloc(bytes);
        if (!dst->rgba) return PP_NOMEM;
        dst->capacity=bytes;
    }
    dst->stride=4*v->q.output_width;
    v->q.sample=sample;
    *events=0;
    return pp_render(v->renderer,&v->q,dst,events);
}

// One index byte and a little-endian absolute sample per request.
// Both slots draw into the same destination. Every response is a full frame.
static int stream_collection(shelf *book, uint32_t limit) {
    slot slots[2]={0};
    pp_target dst={0};
    int latest=0, status=0, paired=book->keep_pair;
    for (;;) {
        uint8_t input[9];
        size_t got=fread(input,1,sizeof input,stdin);
        if (ferror(stdin)) { status=1; break; }
        if (!got) break;
        if (got!=sizeof input) { status=2; break; }
        uint64_t value=0;
        for (int i=8;i>0;--i) value=value*256+input[i];
        if (input[0]==255) {
            // Control messages never change the active bookmark. Zero also
            // releases the displayed decoder, ready to reopen on demand.
            if (value>2 || (value==2 && !book->keep_pair)) { status=2; break; }
            paired=value==2;
            if (!paired) {
                release_slot(slots+(latest^1));
                discard_target(&dst);
                if (!value) release_slot(slots+latest);
            }
            int live=(slots[0].source!=NULL)+(slots[1].source!=NULL);
            if (printf("cache %d %d %zu\n",1+paired,live,dst.capacity)<0 ||
                fflush(stdout)) { status=1; break; }
            continue;
        }
        if (input[0]>=book->count) { status=2; break; }
        member *m=book->items+input[0];
        if (paired && slots[latest].source!=m) latest^=1;
        slot *v=slots+latest;
        uint64_t events=0;
        pp_result rc=collection_frame(v,m,limit,value,&dst,&events);
        if (rc==PP_NOMEM && (paired || dst.capacity)) {
            // Nothing has been submitted. Retry once without either cached
            // decoder or the previous high-water output allocation.
            paired=0;
            release_slot(slots);
            release_slot(slots+1);
            discard_target(&dst);
            rc=collection_frame(v,m,limit,value,&dst,&events);
        }
        if (rc) { status=rc==PP_LIMIT || rc==PP_INVALID ? 2 : 1; break; }
        pp_request q=v->q;
        size_t bytes=dst.stride*q.output_height;
        if (printf("%u %u",q.output_width,q.output_height)<0) { status=1; break; }
        for (uint32_t i=0;i<v->info.events;++i) {
            char name[49];
            if ((events>>i&1) && (pp_event_name(v->scene,i,name) || printf(" %s",name)<0)) {
                status=1; break;
            }
        }
        if (status || putchar('\n')==EOF || fwrite(dst.rgba,1,bytes,stdout)!=bytes ||
            fflush(stdout)) { status=1; break; }
        if (book->edit) {
            if (pp_save_request(&v->edition,&q,m->view,sizeof m->view,&m->length)) { status=2; break; }
            book->current=input[0];
        }
    }
    if (!status && book->edit) status=save_positions(book);
    free(dst.rgba);
    release_slot(slots);
    release_slot(slots+1);
    return status;
}

static int decimal(const char *arg, uint64_t cap, uint64_t *value) {
    char *end;
    errno = 0;
    *value = strtoull(arg, &end, 10);
    return !errno && *arg >= '0' && *arg <= '9' && !*end && *value <= cap;
}

static pp_result region_read(void *ctx,size_t offset,uint8_t *dst,size_t n) {
    FILE *f=ctx;
    if (fseek(f,(long)offset,SEEK_SET) || fread(dst,1,n,f)!=n) return PP_INTERNAL;
    return PP_OK;
}

static int region_file(const char *path,pp_rect64 rect,size_t max_read,int covered,uint8_t **out,size_t *size) {
    FILE *f=fopen(path,"rb");
    if (!f) return 1;
    long length=fseek(f,0,SEEK_END)?-1:ftell(f);
    size_t capacity=(3u<<20)+(covered?20:0);
    uint8_t *data=malloc(capacity);
    pp_result rc=length<0 || !data ? PP_INTERNAL :
        (covered?pp_read_covered_region:pp_read_region)(region_read,f,(size_t)length,max_read,rect,data,capacity,size);
    fclose(f);
    if (rc) {
        free(data);
        return rc==PP_NOMEM || rc==PP_INTERNAL ? 1 : 3;
    }
    *out=data;
    return 0;
}

static int read_view(const char *path, const pp_edition *edition, pp_phase storage[64], pp_request *req) {
    uint8_t record[PP_REQUEST_BYTES + 1];
    FILE *input = fopen(path, "rb");
    if (!input) return 1;
    size_t length = fread(record, 1, sizeof record, input);
    int failed = ferror(input);
    fclose(input);
    if (failed) return 1;
    if (pp_restore_request(edition, record, length, storage, req)) {
        fputs("Invalid request or mismatched edition.\n", stderr);
        return 2;
    }
    return 0;
}

// Count first, then emit the same horizontal runs without a second framebuffer.
// Each rectangle has four little-endian u16 fields and tightly packed RGBA rows.
static size_t runs(const pp_target *dst, uint32_t h, const uint32_t *cells, int emit) {
    uint32_t w = dst->stride / 4, cols = (w + 7) / 8;
    size_t size = 0;
    for (uint32_t y = 0; y < h; y += 8, cells += cols) {
        uint32_t rows = h-y < 8 ? h-y : 8;
        for (uint32_t i = 0; i < cols;) {
            if (!cells[i]) { ++i; continue; }
            uint32_t x = 8*i;
            while (i < cols && cells[i]) ++i;
            uint32_t width = (8*i < w ? 8*i : w) - x;
            size += 8 + 4*width*rows;
            if (!emit) continue;
            uint8_t rect[] = {x,x>>8,y,y>>8,width,width>>8,rows,0};
            if (fwrite(rect,1,8,stdout) != 8) return SIZE_MAX;
            for (uint32_t j = y; j < y+rows; ++j)
                if (fwrite(dst->rgba + 4*(j*w+x),4,width,stdout) != width) return SIZE_MAX;
        }
    }
    return size;
}

// A host sends length-prefixed PR01 records, or absolute u64 microseconds
// against a resident validated take. Both paths use the same retained view.
static int stream_views(const pp_edition *edition, pp_scene *scene, uint32_t limit, int delta,
                        uint32_t grid, uint32_t passes, const pp_take *take, uint64_t origin) {
    pp_scene_info info;
    pp_renderer *r;
    if (pp_describe(scene, &info)) return 1;
    pp_result rc = grid ? pp_create_indexed_strips(scene,limit,grid,passes,&r) :
                   limit <= 131072 ? pp_create_indexed_view(scene,limit,&r) : PP_UNSUPPORTED;
    if (grid && rc != PP_OK) return rc == PP_UNSUPPORTED || rc == PP_LIMIT ? 2 : 1;
    if (rc == PP_UNSUPPORTED) rc = pp_create_layer_view(scene, limit, &r);
    if (rc == PP_UNSUPPORTED) rc = pp_create_renderer(scene, &r);
    if (rc != PP_OK) return 1;
    pp_target dst = {0};
    int indexed = !strncmp(edition->media.format, "QFP", 3);
    pp_indexed_state state = {0};
    pp_panorama_state panorama = {0};
    uint32_t *cells = NULL;
    size_t capacity = 0;
    uint8_t previous[PP_REQUEST_BYTES];
    uint32_t saved = 0;
    uint64_t events = 0;
    int status = 0;
    for (;;) {
        uint8_t header[8], record[PP_REQUEST_BYTES];
        size_t want=take?8:4;
        size_t got = fread(header, 1, want, stdin);
        if (ferror(stdin)) { status = 1; break; }
        if (!got) break;
        if (got != want) { status = 2; break; }
        pp_phase storage[64];
        pp_request q;
        uint32_t n;
        uint64_t wake=0;
        if (take) {
            uint64_t us=0;
            for (int i=7;i>=0;i--) us=us*256+header[i];
            us=us>UINT64_MAX-origin?UINT64_MAX:origin+us;
            size_t length;
            if (pp_take_at(take,us,storage,&q) ||
                pp_save_request(edition,&q,record,sizeof record,&length)) { status=2; break; }
            n=(uint32_t)length;
            if ((uint64_t)q.output_width*q.output_height>limit ||
                pp_take_next(take,scene,us,1,&wake)) { status=2; break; }
            if (wake) wake-=origin;
        } else {
            n=header[0] | header[1]<<8 | header[2]<<16 | (uint32_t)header[3]<<24;
            if (n < 48 || n > sizeof record || (n-48)%56) { status = 2; break; }
            if (fread(record, 1, n, stdin) != n) { status = ferror(stdin) ? 1 : 2; break; }
            if (pp_restore_request(edition, record, n, storage, &q) ||
                (uint64_t)q.output_width*q.output_height > limit) { status = 2; break; }
        }
        // An opted-in compact stream can refuse a camera without losing
        // the last accepted delta base. Check before growing either buffer.
        if (grid && pp_indexed_work(scene,&q,grid,passes,&(pp_work){0},&(uint32_t){0})==PP_LIMIT) {
            if (fputs("0 0 limit\n",stdout)==EOF || fflush(stdout)) { status=1; break; }
            continue;
        }
        size_t bytes = 4*q.output_width*q.output_height;
        if (bytes > dst.capacity) {
            free(dst.rgba);
            dst.rgba = malloc(bytes);
            if (!dst.rgba) { status = 1; break; }
            dst.capacity = bytes;
        }
        dst.stride = 4*q.output_width;
        size_t payload = bytes;
        if (delta && saved == n && !memcmp(previous,record,n)) {
            payload = 0;
        } else if (delta) {
            size_t count = ((q.output_width+7)/8)*((q.output_height+7)/8);
            if (count > capacity) {
                free(cells);
                cells = malloc(count*sizeof *cells);
                if (!cells) { status = 1; break; }
                capacity = count;
            }
            uint32_t *pixels = (uint32_t *)dst.rgba;
            // Multi-pass adaptive presentation always submits the full frame.
            // Use exact retained cells for explicitly budgeted pipe output.
            if (indexed && !grid)
                rc = pp_update_indexed(r,&q,pixels,bytes/4,cells,count,&state);
            else if (pp_scene_panorama(scene))
                rc = pp_update_panorama(r,&q,pixels,bytes/4,cells,count,&panorama);
            else
                rc = pp_patch_sequence(r,&q,pixels,bytes/4,cells,count,&state.layout,&events,0);
            if (rc == PP_OK && !state.full) {
                size_t size = runs(&dst,q.output_height,cells,0);
                if (size < bytes) payload = size;
            }
        } else rc = pp_render(r, &q, &dst, &events);
        if (rc != PP_OK) { status = rc == PP_INVALID || rc == PP_LIMIT ? 2 : 1; break; }
        // The metadata line and pixels share one pipe to preserve ordering.
        if (printf("%" PRIu32 " %" PRIu32, q.output_width, q.output_height) < 0) {
            status = 1; break;
        }
        if (delta && printf(" %zu", payload) < 0) { status = 1; break; }
        if (take && printf(" %" PRIu64,wake)<0) { status=1; break; }
        for (uint32_t i = 0; i < info.events; ++i) {
            char name[49];
            if ((events >> i & 1) && (pp_event_name(scene, i, name) || printf(" %s", name) < 0)) {
                status = 1; break;
            }
        }
        if (status || putchar('\n') == EOF) { status = 1; break; }
        if ((payload == bytes && fwrite(dst.rgba,1,bytes,stdout) != bytes) ||
            (payload && payload < bytes && runs(&dst,q.output_height,cells,1) != payload) ||
            fflush(stdout)) { status = 1; break; }
        if (delta) { memcpy(previous,record,n); saved = n; }
    }
    free(cells);
    free(dst.rgba);
    pp_destroy_renderer(r);
    return status;
}

static void deadline(uint64_t sample, uint64_t delta) {
    if (delta) printf("\"%" PRIu64 "\"", sample + delta);
    else fputs("null", stdout);
}

// The metadata parser excludes control characters from titles. Clock and
// event names have a smaller ASCII alphabet and need no escaping.
static void title(const char *text) {
    putchar('"');
    for (const unsigned char *p=(const unsigned char *)text; *p; ++p) {
        if (*p=='"' || *p=='\\') putchar('\\');
        putchar(*p);
    }
    putchar('"');
}

static int controls(int argc, char **argv, pp_scene *scene, const pp_scene_info *info,
                    const pp_edition *edition, const pp_edition *base, pp_request q, shelf *book) {
    const pp_media_info *m = &edition->media;
    pp_phase holds[64] = {0};
    int fit = !strcmp(argv[2], "--fit");
    int inspect = !strcmp(argv[2], "--inspect") || !strcmp(argv[2], "--inspect-playback");
    uint64_t capacity = UINT64_MAX, grid_pixels = 0, strips = 0;
    pp_panorama_work cost = {UINT64_MAX, UINT64_MAX};
    int spatial_limit = 0;
    pp_work limits = {UINT64_MAX, UINT64_MAX, UINT64_MAX, UINT64_MAX};
    int scene_limit = 0;
    int i = 3;
    if (book) {
        member *item=book->items+book->current;
        if (pp_restore_request(edition,item->view,item->length,holds,&q)) return 2;
    } else if (base) {
        if ((strcmp(m->format,"LFB1") && strcmp(m->format,"LFD1")) ||
            base->width != edition->width || base->height != edition->height ||
            strcmp(base->media.title,m->title) || base->media.clocks != m->clocks) return 2;
        for (unsigned j=0; j<m->clocks; j++)
            if (strcmp(base->media.names[j],m->names[j])) return 2;
        int rc = read_view(argv[5], base, holds, &q);
        if (rc) return rc;
        i = 6;
    } else if (i < argc && !strcmp(argv[i], "--from")) {
        if (++i == argc) return 2;
        int rc = read_view(argv[i++], edition, holds, &q);
        if (rc) return rc;
    } else {
        // Fit a whole panorama without requiring a world-sized destination.
        uint32_t scale = (info->width + 3439) / 3440;
        uint32_t vertical = (info->height + 1439) / 1440;
        if (vertical > scale) scale = vertical;
        q.output_width = (info->width + scale - 1) / scale;
        q.output_height = (info->height + scale - 1) / scale;
    }
    q.phases = holds;
    q.phase_count = m->clocks;
    while (i < argc) {
        const char *opt = argv[i++];
        if (fit && !strcmp(opt, "--output-bytes")) {
            if (i == argc || !decimal(argv[i++], UINT64_MAX, &capacity)) return 2;
        } else if ((fit || inspect) && !strcmp(opt, "--grid-strips")) {
            if (i == argc || !decimal(argv[i++], 64, &strips) || !strips) return 2;
        } else if ((fit || inspect) && !strcmp(opt, "--grid-pixels")) {
            if (i == argc || !decimal(argv[i++], 131072, &grid_pixels) || !grid_pixels) return 2;
        } else if (fit && (!strcmp(opt, "--writes") || !strcmp(opt, "--edges"))) {
            uint64_t *field = !strcmp(opt, "--writes") ? &cost.writes : &cost.edges;
            if (i == argc || !decimal(argv[i++], UINT64_MAX, field)) return 2;
            spatial_limit = 1;
        } else if (fit && (!strcmp(opt,"--spans") || !strcmp(opt,"--source-writes") ||
                           !strcmp(opt,"--wake-edges") || !strcmp(opt,"--wake-spans"))) {
            uint64_t *field = !strcmp(opt,"--spans") ? &limits.max_spans :
                              !strcmp(opt,"--source-writes") ? &limits.max_source_writes :
                              !strcmp(opt,"--wake-edges") ? &limits.max_wake_edges : &limits.max_wake_spans;
            if (i == argc || !decimal(argv[i++], UINT64_MAX, field)) return 2;
            scene_limit = 1;
        } else if (!strcmp(opt, "--sample")) {
            if (i == argc || !decimal(argv[i++], UINT64_MAX, &q.sample)) return 2;
        } else if (!strcmp(opt, "--view")) {
            uint64_t a[6];
            if (argc-i < 6) return 2;
            for (int j=0; j<6; j++) if (!decimal(argv[i++], UINT32_MAX, &a[j])) return 2;
            q.world = (pp_rect64){a[0], a[1], a[2], a[3]};
            q.output_width = a[4];
            q.output_height = a[5];
        } else if (!strcmp(opt, "--hold") || !strcmp(opt, "--release")) {
            if (i == argc) return 2;
            unsigned slot = 0;
            while (slot < m->clocks && strcmp(m->names[slot], argv[i])) slot++;
            if (slot == m->clocks) return 2;
            i++;
            uint64_t n=0, d=0;
            if (!strcmp(opt, "--hold") && (argc-i < 2 ||
                !decimal(argv[i++], UINT32_MAX, &n) ||
                !decimal(argv[i++], UINT32_MAX, &d) || n >= d)) return 2;
            holds[slot] = (pp_phase){n,d};
        } else return 2;
    }
    if (scene_limit) {
        pp_work actual;
        if (pp_scene_panorama(scene) || pp_describe_work(scene,&actual) ||
            actual.max_spans > limits.max_spans/(strips?strips:1) || actual.max_source_writes > limits.max_source_writes ||
            actual.max_wake_edges > limits.max_wake_edges || actual.max_wake_spans > limits.max_wake_spans)
            return 2;
    }
    if (strips && !grid_pixels) return 2;
    if (fit && grid_pixels) {
        if (spatial_limit || pp_fit_indexed_strips(scene,&q,capacity,grid_pixels,strips?strips:1,&q)) return 2;
    } else if (fit && pp_fit_playback(scene, &q, capacity, spatial_limit ? &cost : NULL, &q)) return 2;
    uint8_t record[PP_REQUEST_BYTES];
    size_t length;
    if (pp_save_request(edition, &q, record, sizeof record, &length)) return 2;
    if (book) {
        const pp_panorama *world=pp_scene_panorama(scene);
        pp_panorama_work view;
        if (world && pp_panorama_estimate(world,&q,&view)) return 2;
        member *item=book->items+book->current;
        memcpy(item->view,record,length);
        item->length=length;
        return save_positions(book);
    }
    if (fit || !strcmp(argv[2], "--save"))
        return fwrite(record,1,length,stdout) != length || fflush(stdout) != 0;

    uint64_t wake, visual;
    pp_control_state state = {0};
    if (pp_next_change(scene, &q, &wake) || pp_next_visual_change(scene, &q, &visual) ||
        (info->events && pp_control(scene, &q, &state))) return 1;
    const pp_panorama *world = pp_scene_panorama(scene);
    pp_panorama_work view;
    pp_work bounds;
    uint32_t passes = 0;
    int playback = !strcmp(argv[2], "--inspect-playback");
    if (world) {
        pp_result rc = playback ? pp_panorama_playback(world, &q, &view)
                                : pp_panorama_estimate(world, &q, &view);
        if (rc != PP_OK) return rc == PP_LIMIT ? 2 : 1;
    } else if (pp_describe_work(scene, &bounds)) return 1;
    if (grid_pixels && pp_indexed_work(scene,&q,grid_pixels,strips?strips:1,&bounds,&passes)) return 2;
    printf("{\"work\":{\"outputBytes\":%u,", 4*q.output_width*q.output_height);
    if (strips>1) printf("\"gridStrips\":%u,", passes);
    if (world) {
        printf("\"scope\":\"%s\",\"writes\":%" PRIu64 ",\"edges\":%" PRIu64,
               playback ? "playback" : "request", view.writes, view.edges);
    } else {
        printf("\"scope\":\"scene\",\"maxSpans\":%" PRIu64 ",\"maxSourceWrites\":%" PRIu64
               ",\"maxWakeEdges\":%" PRIu64 ",\"maxWakeSpans\":%" PRIu64,
               bounds.max_spans, bounds.max_source_writes, bounds.max_wake_edges, bounds.max_wake_spans);
    }
    printf("},\"format\":\"%s\",\"title\":", m->format);
    title(m->title);
    printf(",\"width\":%u,\"height\":%u,\"hz\":%u,\"clocks\":[",info->width,info->height,info->hz);
    for (unsigned j=0; j<m->clocks; j++) printf("%s\"%s\"",j?",":"",m->names[j]);
    printf("],\"request\":{\"sample\":\"%" PRIu64 "\",\"viewport\":{\"x\":%" PRIu64
           ",\"y\":%" PRIu64 ",\"width\":%" PRIu64 ",\"height\":%" PRIu64 "},"
           "\"outputWidth\":%u,\"outputHeight\":%u", q.sample, q.world.x, q.world.y,
           q.world.width, q.world.height, q.output_width, q.output_height);
    if (m->clocks) {
        fputs(",\"phases\":{",stdout);
        int comma = 0;
        for (unsigned j=0; j<m->clocks; j++) if (holds[j].denominator) {
            printf("%s\"%s\":[%u,%u]",comma?",":"",m->names[j],holds[j].numerator,holds[j].denominator);
            comma = 1;
        }
        putchar('}');
    }
    fputs("},\"events\":[",stdout);
    int comma = 0;
    for (unsigned j=0; j<info->events; j++) if ((state.events >> j) & 1) {
        char name[49];
        if (pp_event_name(scene,j,name)) return 1;
        printf("%s\"%s\"",comma?",":"",name);
        comma = 1;
    }
    fputs("],\"nextChange\":",stdout);
    deadline(q.sample,wake);
    fputs(",\"nextVisualChange\":",stdout);
    deadline(q.sample,visual);
    puts("}");
    return ferror(stdout) || fflush(stdout) != 0;
}
// Use the same camera and phase validation as a standalone PR01 edit.
static int edit_collection(shelf *book, const uint8_t *wire, size_t length) {
    pp_scene *scene;
    pp_edition edition;
    pp_scene_info info;
    if (pp_open_edition(wire,length,length,NULL,NULL,&edition,&scene)) return 1;
    int rc=pp_describe(scene,&info) ? 1 :
        controls(book->edit_count,book->edit,scene,&info,&edition,NULL,(pp_request){0},book);
    pp_close(scene);
    return rc;
}

static int backup_view(const pp_backup_member *m, uint64_t delta, uint32_t stream_limit) {
    slot v={0};
    pp_take take;
    pp_target dst={0};
    uint64_t events=0;
    uint64_t us=delta>UINT64_MAX-m->us?UINT64_MAX:m->us+delta;
    int status=1;
    if (pp_open_edition(m->painting,m->painting_size,m->painting_size,NULL,NULL,&v.edition,&v.scene) ||
        pp_describe(v.scene,&v.info) ||
        pp_open_take(&v.edition,v.info.hz,m->recording,m->recording_size,&take)) goto done;
    if (stream_limit) {
        status=stream_views(&v.edition,v.scene,stream_limit,1,0,0,&take,m->us);
        goto done;
    }
    if (pp_take_at(&take,us,v.storage,&v.q) || for_grid(v.scene,&v.q,&v.renderer)) goto done;
    dst.stride=4*v.q.output_width;
    dst.capacity=dst.stride*v.q.output_height;
    dst.rgba=malloc(dst.capacity);
    if (!dst.rgba || pp_render(v.renderer,&v.q,&dst,&events)) goto done;
    for (uint32_t i=0;i<v.info.events;i++) if ((events>>i)&1) {
        char name[49];
        if (pp_event_name(v.scene,i,name)) goto done;
        fprintf(stderr,"%s\n",name);
    }
    status=fwrite(dst.rgba,1,dst.capacity,stdout)!=dst.capacity || fflush(stdout);
done:
    discard_target(&dst);
    release_slot(&v);
    return status;
}

static int backup_command(int argc, char **argv) {
    uint64_t delta=0;
    int advance=!strcmp(argv[1],"--advance-backup");
    int stream=!strcmp(argv[1],"--backup-stream");
    if (stream && argc!=5) return 2;
    if (argc<3 || argc>5 || (advance && argc!=4) ||
        ((advance || argc==5) && !decimal(argv[argc-1],UINT64_MAX,&delta))) return 2;
    if (stream && (!delta || delta>3440*1440)) return 2;
    uint8_t *wire=NULL;
    size_t n=0,count=0;
    int status=bounded_file(argv[2],1,&wire,&n,PP_BACKUP_BYTES);
    if (status) return status;
    pp_backup_member items[128];
    if (advance) {
        if (pp_backup_advance(wire,n,NULL,delta)) status=2;
        else status=fwrite(wire,1,n,stdout)!=n || fflush(stdout);
    } else if (pp_backup_open(wire,n,NULL,items,128,&count)) status=2;
    else if (argc==3) {
        for (size_t i=0;i<count;i++) printf("%s\t%" PRIu64 "\n",items[i].key,items[i].us);
        status=fflush(stdout)!=0;
    } else {
        status=2;
        for (size_t i=0;i<count;i++) if (!strcmp(items[i].key,argv[3])) {
            status=backup_view(&items[i],delta,stream?(uint32_t)delta:0);
            break;
        }
    }
    free(wire);
    return status;
}
#endif

int main(int argc, char **argv) {
    int replay = 0, play = 0;
    uint64_t count = 1, step = 1, cells = 0, passes = 0;
#ifndef PP_DECODED_ONLY
    if (argc>=2 && (!strcmp(argv[1],"--backup") || !strcmp(argv[1],"--backup-stream") || !strcmp(argv[1],"--advance-backup")))
        return backup_command(argc,argv);
    if (argc>=2 && !strcmp(argv[1],"--advance-gallery")) {
        uint64_t delta;
        if (argc!=4 || !decimal(argv[3],UINT64_MAX,&delta)) return 2;
        uint8_t *data=NULL;
        size_t length=0;
        int rc=bounded_file(argv[2],1,&data,&length,PP_GALLERY_MARK_MAX);
        if (rc==3 || (!rc && pp_gallery_mark_advance(data,length,delta))) rc=2;
        if (!rc && (fwrite(data,1,length,stdout)!=length || fflush(stdout))) rc=1;
        free(data);
        return rc;
    }
    if (argc==8 && strcmp(argv[1],"--collection") && strcmp(argv[1],"--region") &&
        (!strcmp(argv[2],"--request") || !strcmp(argv[2],"--stream") || !strcmp(argv[2],"--stream-delta")) &&
        !strcmp(argv[4],"--grid-pixels") &&
        !strcmp(argv[6],"--grid-strips")) {
        if (!decimal(argv[5],131072,&cells) || !cells || !decimal(argv[7],64,&passes) || !passes) return 2;
        argc=4;
    }
    int regional=argc>=2 && !strcmp(argv[1],"--region");
    pp_rect64 rect={0};
    uint64_t max_read=(8u<<20)+2064;
    const char *region_path=NULL;
    if (regional) {
        if (argc<7 || !decimal(argv[3],4000000,&rect.x) || !decimal(argv[4],4000000,&rect.y) ||
            !decimal(argv[5],4000000,&rect.width) || !decimal(argv[6],4000000,&rect.height)) return 2;
        region_path=argv[2];
        int pos=7;
        if (argc>=9 && !strcmp(argv[pos],"--max-read")) {
            if (!decimal(argv[pos+1],(8u<<20)+2064,&max_read)) return 2;
            pos+=2;
        }
        int covered=argc==pos+1 && !strcmp(argv[pos],"--covered");
        if (argc==pos || covered) {
            uint8_t *data;
            size_t size;
            int rc=region_file(region_path,rect,max_read,covered,&data,&size);
            if (rc) return rc;
            rc=fwrite(data,1,size,stdout)!=size || fflush(stdout);
            free(data);
            return rc;
        }
        if (argc!=pos+2 || strcmp(argv[pos],"--request")) return 2;
        argv+=pos-2;
        argc=4;
    }
    int collection=!regional && argc>=4 && !strcmp(argv[1],"--collection"), wanted=-1;
    uint64_t shelf_limit=0;
    int edit_count=0, keep_pair=0;
    char **shelf_edit=NULL;
    uint8_t record[PP_REQUEST_BYTES];
    size_t record_size=0;
    if (collection) {
        int pos=4;
        if (argc>=6 && !strcmp(argv[pos],"--member")) {
            uint64_t index;
            if (!decimal(argv[pos+1],127,&index)) return 2;
            wanted=(int)index;
            pos+=2;
        }
        if (argc>=6 && !strcmp(argv[4],"--stream")) {
            for (int i=6;i<argc;++i) {
                if (!strcmp(argv[i],"--save") && !shelf_edit) shelf_edit=argv+i;
                else if (!strcmp(argv[i],"--keep-pair") && !keep_pair) keep_pair=1;
                else return 2;
            }
            if (!decimal(argv[5],3440*1440,&shelf_limit) || !shelf_limit) return 2;
        } else if (argc>pos && !strcmp(argv[pos],"--save")) {
            // controls expects the mode at argv[2].
            shelf_edit=argv+pos-2;
            edit_count=argc-pos+2;
        } else if (argc!=pos) {
            if (argc!=pos+3 || strcmp(argv[pos],"--play") ||
                !decimal(argv[pos+1],UINT64_MAX,&count) || !count ||
                !decimal(argv[pos+2],UINT64_MAX,&step) || !step) return 2;
            play=1;
        }
        argc=4;
    }
    if (!collection) play = argc == 6 && !strcmp(argv[2], "--play");
    if (!collection && play && (!decimal(argv[4], UINT64_MAX, &count) || !count ||
                 !decimal(argv[5], UINT64_MAX, &step) || !step)) return 2;
    int edit = !collection && argc >= 3 && (!strcmp(argv[2], "--fit") || !strcmp(argv[2], "--inspect") || !strcmp(argv[2], "--inspect-playback") || !strcmp(argv[2], "--save"));
    int timeline=!collection && !regional && argc==5 && !strcmp(argv[2],"--take-stream");
    int delta = timeline || (!collection && argc == 4 && !strcmp(argv[2], "--stream-delta"));
    int stream = delta || (!collection && argc == 4 && !strcmp(argv[2], "--stream"));
    uint64_t limit = 0;
    if (stream && (!decimal(argv[timeline?4:3], 3440*1440, &limit) || !limit)) return 2;
    uint64_t us=0;
    int mark=!collection && !regional && argc==5 && !strcmp(argv[2],"--mark-take");
    int resume_take=!collection && !regional && (argc==5 || argc==6) && !strcmp(argv[2],"--resume-take");
    int gallery_take=!collection && !regional && (argc==6 || argc==7) && !strcmp(argv[2],"--resume-gallery");
    uint8_t gallery_mark[PP_TAKE_MARK_BYTES];
    int timed=gallery_take || mark || resume_take || (!collection && !regional && argc==5 && !strcmp(argv[2],"--take"));
    uint64_t elapsed=0;
    if (timed && !gallery_take && !resume_take && !decimal(argv[4],UINT64_MAX,&us)) return 2;
    if (resume_take && argc==6 && !decimal(argv[5],UINT64_MAX,&elapsed)) return 2;
    if (gallery_take && argc==7 && !decimal(argv[6],UINT64_MAX,&elapsed)) return 2;
    replay = timed || collection || stream || edit || play || (argc == 4 && !strcmp(argv[2], "--request"));
#endif
    if (!replay && argc != 3 && argc != 9) return 2;
    if (pp_abi_version() != PP_ABI_VERSION) return 1;
    char *end;
    errno = 0;
    uint64_t sample = 0;
    if (!replay) {
        sample = strtoull(argv[2], &end, 10);
        if (errno || *end || *argv[2]<'0' || *argv[2]>'9') return 2;
    }
#ifndef PP_DECODED_ONLY
    // Release the base before opening detail. Only its validated identity,
    // timing and bindings are needed to restore the previous request.
    pp_edition previous, *base = NULL;
    uint32_t base_hz = 0;
    if (!collection && argc >= 4 && !strcmp(argv[2],"--fit") && !strcmp(argv[3],"--from-base")) {
        if (argc < 6) return 2;
        uint8_t *wire;
        size_t length;
        int rc = read_file(argv[4],1,&wire,&length);
        if (rc) return rc;
        pp_scene *old;
        pp_result result = pp_open_edition(wire,length,length,NULL,NULL,&previous,&old);
        free(wire);
        if (result != PP_OK) return result == PP_NOMEM || result == PP_INTERNAL ? 1 : 3;
        pp_scene_info description;
        result = pp_describe(old,&description);
        pp_close(old);
        if (result != PP_OK) return 1;
        if (strcmp(previous.media.format,"LFB1") && strcmp(previous.media.format,"LFD1")) return 2;
        base_hz = description.hz;
        base = &previous;
    }
#endif
    uint8_t *bytes=NULL;
    size_t n=0;
    int status;
#ifndef PP_DECODED_ONLY
    if (regional) status=region_file(region_path,rect,max_read,0,&bytes,&n);
    else if (collection) {
        status=open_collection(argv[2],argv[3],wanted,(uint32_t)shelf_limit,edit_count,shelf_edit,keep_pair,&bytes,&n,record,&record_size);
        if (shelf_limit || shelf_edit) return status;
    }
    else
#endif
        status=read_file(argv[1],replay,&bytes,&n);
    if (status) return status;
    pp_scene *s;
    pp_renderer *r;
    pp_scene_info info;
#ifdef PP_DECODED_ONLY
    if (pp_open(bytes,n,NULL,&s)) return 1;
#else
    pp_edition edition;
    if (gallery_take) {
        uint8_t *data=NULL;
        size_t length=0;
        status=bounded_file(argv[4],1,&data,&length,PP_GALLERY_MARK_MAX);
        if (status==3 || (!status && pp_gallery_mark_find(data,length,argv[5],bytes,n,gallery_mark))) status=2;
        free(data);
        if (status) { free(bytes); return status; }
    }
    if (replay) {
        pp_result rc = pp_open_edition(bytes,n,n,NULL,NULL,&edition,&s);
        if (rc != PP_OK) {
            free(bytes);
            if (rc == PP_INVALID || rc == PP_UNSUPPORTED || rc == PP_LIMIT) {
                fputs("Invalid or unsupported painting.\n", stderr);
                return 3;
            }
            return 1;
        }
    } else if (pp_open_media(bytes,n,n,NULL,NULL,NULL,&s)) return 1;
#endif
    free(bytes);
    if (pp_describe(s,&info)) return 1;
    uint32_t w=info.width, h=info.height;
    pp_request req = {sample,{0,0,w,h},w,h,NULL,0};
#ifndef PP_DECODED_ONLY
    if (stream) {
        pp_take take;
        uint8_t *wire=NULL;
        if (timeline) {
            size_t length=0;
            status=bounded_file(argv[3],1,&wire,&length,PP_TAKE_BYTES);
            if (status==3 || (!status && pp_open_take(&edition,info.hz,wire,length,&take))) status=2;
            if (status) { free(wire); pp_close(s); return status; }
        }
        status = stream_views(&edition, s, (uint32_t)limit, delta, cells, passes,timeline?&take:NULL,0);
        free(wire);
        pp_close(s);
        return status;
    }
    if (edit) {
        int status = base && base_hz != info.hz ? 2 : controls(argc,argv,s,&info,&edition,base,req,NULL);
        pp_close(s);
        return status;
    }
    pp_phase storage[64];
    if (replay) {
        int status;
        if (timed) {
            uint8_t *wire=NULL;
            size_t length=0;
            pp_take take;
            status=bounded_file(argv[3],1,&wire,&length,PP_TAKE_BYTES);
            if (status==3 || (!status && pp_open_take(&edition,info.hz,wire,length,&take))) status=2;
            if (!status && mark) {
                uint8_t data[PP_TAKE_MARK_BYTES];
                if (pp_save_take_mark(&take,us,data,sizeof data)) status=2;
                else if (fwrite(data,1,sizeof data,stdout)!=sizeof data || fflush(stdout)) status=1;
                free(wire);
                pp_close(s);
                return status;
            }
            if (!status && gallery_take) {
                if (pp_restore_take_mark(&take,gallery_mark,sizeof gallery_mark,&us)) status=2;
                else us=elapsed>UINT64_MAX-us ? UINT64_MAX : us+elapsed;
            }
            if (!status && resume_take) {
                uint8_t *data=NULL;
                size_t size=0;
                status=bounded_file(argv[4],1,&data,&size,PP_TAKE_MARK_BYTES);
                if (status==3 || (!status && (pp_restore_take_mark(&take,data,size,&us) ||
                                             elapsed>UINT64_MAX-us))) status=2;
                free(data);
                if (!status) us+=elapsed;
            }
            if (!status && pp_take_at(&take,us,storage,&req)) status=2;
            free(wire);
        } else status = collection ? (pp_restore_request(&edition,record,record_size,storage,&req) ? 2 : 0)
                                : read_view(argv[3], &edition, storage, &req);
        if (status) { pp_close(s); return status; }
        if (regional && (req.world.x!=rect.x || req.world.y!=rect.y ||
                         req.world.width!=rect.width || req.world.height!=rect.height)) {
            pp_close(s);
            return 2;
        }
        if (count - 1 > (UINT64_MAX - req.sample) / step) {
            fputs("Playback would exceed the last sample.\n", stderr);
            pp_close(s);
            return 2;
        }
        w = req.output_width;
        h = req.output_height;
    }
#endif
    if (argc == 9) {
        uint32_t values[6];
        for(int i=0;i<6;i++){
            const char *arg=argv[3+i];
            errno = 0;
            unsigned long long value=strtoull(arg,&end,10);
            if(errno || *arg<'0' || *arg>'9' || *end || value>UINT32_MAX)return 2;
            values[i]=(uint32_t)value;
        }
        req.world=(pp_rect64){values[0],values[1],values[2],values[3]};
        req.output_width=w=values[4];
        req.output_height=h=values[5];
    }
    if(!w||!h||w>3440||h>1440){
        fputs("Supply x y width height output_width output_height with output up to 3440 x 1440.\n",stderr);
        return 2;
    }
#ifndef PP_DECODED_ONLY
    const pp_panorama *panorama = pp_scene_panorama(s);
    if (panorama && !pp_panorama_contains(panorama, req.world)) {
        pp_close(s);
        return 2;
    }
#endif
    pp_result result=cells?pp_create_indexed_strips(s,w*h,cells,passes,&r):for_grid(s,&req,&r);
    if (result != PP_OK) {
        pp_close(s);
        return 1;
    }
    pp_target dst = {malloc(4*w*h),4*w*h,4*w};
    uint64_t events = 0, remaining = 0;
    int ok = dst.rgba != NULL;
    for (uint64_t frame = 0; ok && frame < count; ++frame) {
        // A zero deadline holds through the last representable sample.
        if (!frame || (remaining && remaining <= step)) {
            if (pp_render(r, &req, &dst, &events) ||
                (frame + 1 < count && pp_next_change(s, &req, &remaining))) {
                ok = 0;
                break;
            }
        } else if (remaining) {
            remaining -= step;
        }
        for (uint32_t i = 0; i < info.events; ++i) {
            char name[49];
            if ((events >> i & 1) && !pp_event_name(s, i, name)) {
                if (play) fprintf(stderr, "%" PRIu64 "\t", req.sample);
                fprintf(stderr, "%s\n", name);
            }
        }
        ok = fwrite(dst.rgba, 1, dst.capacity, stdout) == dst.capacity && !fflush(stdout);
        if (frame + 1 < count) req.sample += step;
    }
    free(dst.rgba);
    pp_destroy_renderer(r);
    pp_close(s);
    return !ok;
}
