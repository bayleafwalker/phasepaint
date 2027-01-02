#include "panorama.h"
#include "request.h"
#include "stream-internal.h"
#include "wire-internal.h"
#include "collection-digest.h"

static int bindings(pp_scene *scene, pp_media_info *m, const uint8_t *meta, size_t len) {
    pp_scene_info info;
    if (pp_describe(scene, &info) || info.clocks > 64)
        return 0;
    m->clocks = info.clocks;
    for (unsigned i = 0; i < m->clocks; i++)
        snprintf(m->names[i], 49, "clock-%u", i);
    if (meta && !metadata(meta, len, m->clocks, m->title, m->names))
        return 0;
    const pp_panorama *p = pp_scene_panorama(scene);
    if (p) {
        const char *title = pp_panorama_title(p);
        if (meta && strcmp(title, m->title))
            return 0;
        strcpy(m->title, title);
        for (unsigned i = 0; i < m->clocks; i++) {
            char name[49];
            uint32_t period;
            if (pp_panorama_clock(p, i, name, &period) || (meta && strcmp(name, m->names[i])))
                return 0;
            strcpy(m->names[i], name);
        }
    }
    // PR01 stores the first 48 bytes of each slot including zero padding.
    for (unsigned i = 0; i < m->clocks; i++) {
        size_t used = strlen(m->names[i]);
        memset(m->names[i] + used, 0, 49 - used);
    }
    return 1;
}
typedef struct {
    z_stream z;
    size_t size;
    int ended;
} inflater;

static pp_result read_exact(void *ctx, void *dest, size_t len) {
    inflater *in = ctx;
    z_stream *z = &in->z;
    if (len > in->size - z->total_out || (len && in->ended))
        return PP_INVALID;
    uint8_t spare;
    z->next_out = len ? dest : &spare;
    z->avail_out = len ? len : 1;
    if (!in->ended) {
        int rc = inflate(z, len ? Z_NO_FLUSH : Z_FINISH);
        if (rc == Z_MEM_ERROR)
            return PP_NOMEM;
        if (rc != Z_OK && rc != Z_STREAM_END)
            return PP_INVALID;
        in->ended = rc == Z_STREAM_END;
    }
    if (len)
        return z->avail_out ? PP_INVALID : PP_OK;
    return in->ended && !z->avail_in && z->total_out == in->size ? PP_OK : PP_INVALID;
}

// Account for zlib's private state and sliding window as they are requested.
// Keep the original alignment when prefixing the allocation with its size.
typedef union { max_align_t alignment; size_t bytes; } allocation;
static voidpf reserve_inflate(voidpf opaque,uInt items,uInt size) {
    if(!size || items>(SIZE_MAX-sizeof(allocation))/size)return NULL;
    size_t bytes=sizeof(allocation)+(size_t)items*size;
    allocation *p=pp_internal_alloc(opaque,bytes);
    if(!p)return NULL;
    p->bytes=bytes;
    return p+1;
}
static void release_inflate(voidpf opaque,voidpf address) {
    if(!address)return;
    pp_open_heap *heap=opaque;
    allocation *p=(allocation *)address-1;
    heap->usage.resident-=p->bytes;
    free(p);
}
typedef struct {
    inflater in;
    const uint8_t *input;
    size_t length;
} gallery_reader;

static pp_result read_gallery(void *ctx,void *dst,size_t bytes) {
    gallery_reader *reader=ctx;
    inflater *in=&reader->in;
    if(dst)return read_exact(in,dst,bytes);
    pp_result rc=read_exact(in,NULL,0);
    if(rc)return rc;
    if(!bytes){
        inflateEnd(&in->z);
        return PP_OK;
    }
    if(inflateReset(&in->z)!=Z_OK)return PP_INTERNAL;
    in->ended=0;
    in->z.next_in=(Bytef *)reader->input;
    in->z.avail_in=reader->length;
    uint8_t magic[4];
    rc=read_exact(in,magic,4);
    if(rc)return rc;
    return memcmp(magic,"QFP2",4)?PP_INVALID:PP_OK;
}

static pp_result compressed(pp_open_heap *heap,const uint8_t *b, size_t n, pp_media_info *m, const pp_limits *limits,
                            const pp_work *work, pp_scene **out) {
    gallery_reader reader={.input=b,.length=n,.in={.z={.next_in=(Bytef *)b,.avail_in=n},
                                                   .size=m->decoded_bytes}};
    inflater *in=&reader.in;
    if(heap){
        in->z.zalloc=reserve_inflate;
        in->z.zfree=release_inflate;
        in->z.opaque=heap;
    }
    int init = inflateInit2(&in->z, 16 + MAX_WBITS);
    if (init != Z_OK)
        return init == Z_MEM_ERROR ? PP_NOMEM : PP_INVALID;
    pp_result rc = read_exact(in, m->format, 4);
    if (!rc && (heap || !memcmp(m->format,"PN01",4) || !memcmp(m->format,"PV01",4))) {
        rc=pp_internal_load(heap,(const uint8_t *)m->format,in->size,read_gallery,&reader,limits,work,out);
    } else if (!rc && (!memcmp(m->format, "QFP1", 4) || !memcmp(m->format, "QFP2", 4))) {
        size_t hint = 0;
        const uint8_t tag[] = {12, 0, 'Q', 'P', 8, 0, 'Q', 'F', 'P', '2'};
        if (n >= 32 && b[3] == 4 && !memcmp(b + 10, tag, sizeof tag))
            hint = word(b + 20);
        rc = pp_internal_indexed(read_exact, in, m->format[3] == '2', in->size, hint, limits, work,
                                 out);
    } else if (!rc) {
        uint8_t *buf = malloc(in->size);
        if (!buf)
            rc = PP_NOMEM;
        else {
            memcpy(buf, m->format, 4);
            if (in->size > 4)
                rc = read_exact(in, buf + 4, in->size - 4);
            if (!rc)
                rc = read_exact(in, NULL, 0);
            if (!rc)
                rc = pp_open_bounded(buf, in->size, limits, work, out);
            free(buf);
        }
    }
    if(in->z.state)inflateEnd(&in->z);
    return rc;
}

static pp_result open_media(pp_open_heap *heap,const uint8_t *b, size_t n, size_t max_wire, const pp_limits *limits,
                        const pp_work *work, pp_media_info *info, pp_scene **out) {
    if (!out)
        return PP_INVALID;
    *out = NULL;
    if (!b || n < 4)
        return PP_INVALID;
    if (n > max_wire || n > 36 * 1024 * 1024)
        return PP_LIMIT;
    pp_media_info m = {.wire_bytes = n};
    const uint8_t *meta = NULL;
    size_t len = 0;
    if (!unwrap(&b, &n, &meta, &len))
        return PP_INVALID;
    m.packaged = meta != NULL;
    if (n < 4)
        return PP_INVALID;
    m.compressed = b[0] == 31 && b[1] == 139;
    if (m.compressed && n < 18)
        return PP_INVALID;
    size_t size = m.compressed ? word(b + n - 4) : n;
    if (size < 4)
        return PP_INVALID;
    if (size > 35 * 1024 * 1024 || (limits && size > limits->max_bytes))
        return PP_LIMIT;
    m.decoded_bytes = size;
    pp_result rc;
    if (m.compressed)
        rc = compressed(heap,b, n, &m, limits, work, out);
    else {
        memcpy(m.format, b, 4);
        rc = heap ? pp_internal_load(heap,b,size,NULL,NULL,limits,work,out)
                  : pp_open_bounded(b,size,limits,work,out);
    }
    if (rc)
        return rc;
    if (!bindings(*out, &m, meta, len)) {
        pp_close(*out);
        *out = NULL;
        return PP_INVALID;
    }
    if (info)
        *info = m;
    return PP_OK;
}

pp_result pp_open_media(const uint8_t *b, size_t n, size_t max_wire, const pp_limits *limits,
                        const pp_work *work, pp_media_info *info, pp_scene **out) {
    return open_media(NULL,b,n,max_wire,limits,work,info,out);
}

static pp_result open_edition(pp_open_heap *heap,const uint8_t *b, size_t n, size_t max_wire, const pp_limits *limits,
                          const pp_work *work, pp_edition *edition, pp_scene **out) {
    if (!out)
        return PP_INVALID;
    *out = NULL;
    if (!edition)
        return PP_INVALID;
    pp_result rc = open_media(heap,b, n, max_wire, limits, work, &edition->media, out);
    if (rc)
        return rc;
    pp_scene_info info;
    pp_describe(*out, &info);
    edition->width = info.width;
    edition->height = info.height;
    edition->crc = crc32(0, b, n);
    return PP_OK;
}

pp_result pp_open_edition(const uint8_t *b,size_t n,size_t max_wire,const pp_limits *limits,
                          const pp_work *work,pp_edition *edition,pp_scene **out) {
    return open_edition(NULL,b,n,max_wire,limits,work,edition,out);
}

pp_result pp_gallery_open_edition(pp_gallery *g,const uint8_t *b,size_t n,size_t max_wire,
                                  const pp_limits *limits,const pp_work *work,
                                  pp_edition *edition,pp_scene **out) {
    if(!out)return PP_INVALID;
    *out=NULL;
    pp_open_heap heap={0};
    if(!edition || pp_gallery_measure(g,&heap.usage))return PP_INVALID;
    pp_edition candidate;
    pp_scene *scene=NULL;
    pp_result rc=open_edition(&heap,b,n,max_wire,limits,work,&candidate,&scene);
    pp_internal_observe(g,&heap);
    if(rc)return heap.limited?PP_LIMIT:rc;
    rc=pp_gallery_attach(g,scene);
    if(rc){pp_close(scene);return rc;}
    *edition=candidate;
    *out=scene;
    return PP_OK;
}

static void discard(pp_gallery *g,pp_gallery_slot *slot) {
    if(!slot->scene)return;
    pp_gallery_release(slot->view);
    pp_gallery_detach(g,slot->scene);
    pp_close(slot->scene);
}

pp_result pp_gallery_clear(pp_gallery *g,pp_gallery_slot *slot) {
    if(!slot || !pp_internal_exclusive(g,slot->scene,slot->view))return PP_INVALID;
    discard(g,slot);
    *slot=(pp_gallery_slot){0};
    return PP_OK;
}

pp_result pp_gallery_replace(pp_gallery *g,pp_gallery_slot *slot,const uint8_t *b,size_t n,
    size_t max_wire,const pp_limits *limits,const pp_work *work,const pp_request *q,
    uint32_t passes,int fit) {
    if(!slot || !q || !pp_internal_exclusive(g,slot->scene,slot->view))return PP_INVALID;
    pp_gallery_slot next={0};
    pp_result rc=pp_gallery_open_edition(g,b,n,max_wire,limits,work,&next.edition,&next.scene);
    if(rc)return rc;
    rc=pp_internal_reuse(slot->view,next.scene,q,passes,fit,&next.plan,&next.events);
    if(!rc){
        next.view=slot->view;
        next.rgba=slot->rgba;
        slot->view=NULL; // old scene is now detached from the transferred view
    }else if(rc==PP_UNSUPPORTED){
        rc=pp_gallery_acquire(g,next.scene,q,passes,fit,&next.plan,&next.view);
        if(!rc){
            pp_request first=*q;
            first.output_width=next.plan.width;
            first.output_height=next.plan.height;
            rc=pp_gallery_draw(next.view,&first,&next.rgba,&next.events);
        }
    }
    if(rc){discard(g,&next);return rc;}
    discard(g,slot);
    *slot=next;
    return PP_OK;
}

static void put(uint8_t *p, uint32_t x) {
    for (int i = 0; i < 4; i++)
        p[i] = x >> (8 * i);
}
pp_result pp_save_request(const pp_edition *e, const pp_request *q, uint8_t *out, size_t cap,
                          size_t *written) {
    if (!e || !q || !out || !written || e->media.clocks > 64 || q->phase_count > e->media.clocks ||
        (q->phase_count && !q->phases) || !pp_view_fits(q, e->width, e->height))
        return PP_INVALID;
    uint8_t buf[PP_REQUEST_BYTES] = {0};
    memcpy(buf, "PR01", 4);
    put(buf + 4, e->crc);
    put(buf + 8, e->media.wire_bytes);
    put(buf + 12, q->sample);
    put(buf + 16, q->sample >> 32);
    put(buf + 20, q->world.x);
    put(buf + 24, q->world.y);
    put(buf + 28, q->world.width);
    put(buf + 32, q->world.height);
    put(buf + 36, q->output_width);
    put(buf + 40, q->output_height);
    size_t at = 44;
    for (unsigned i = 0; i < q->phase_count; i++) {
        pp_phase p = q->phases[i];
        if (!p.denominator && !p.numerator)
            continue;
        if (p.numerator >= p.denominator)
            return PP_INVALID;
        memcpy(buf + at, e->media.names[i], 48);
        put(buf + at + 48, p.numerator);
        put(buf + at + 52, p.denominator);
        at += 56;
    }
    if (cap < at + 4)
        return PP_LIMIT;
    put(buf + at, crc32(0, buf, at));
    memcpy(out, buf, at + 4);
    *written = at + 4;
    return PP_OK;
}
pp_result pp_restore_request(const pp_edition *e, const uint8_t *b, size_t n, pp_phase storage[64],
                             pp_request *out) {
    return restore_record(e, b, n, storage, out);
}
#include "region-internal.h"

// TK01 stores a canonical PR01 per key, plus the index of the last
// explicit seek. All offsets are checked before exposing a borrowed take.
// TD01 has no row for key zero. Later rows follow the template's
// ordered held clocks, skipping any free clocks in the restored request.
static const uint8_t *dense_row(const uint8_t *b, uint32_t i) {
    size_t size=word(b+12), stride=8+8*((size-48)/56);
    return b+16+size+stride*(i-1);
}
static uint64_t take_time(const uint8_t *b, uint32_t i) {
    if (!i) return 0;
    const uint8_t *p;
    if (b[1]=='C') p=b+16+word(b+12)+8*(i-1);
    else p=b[1]=='D' ? dense_row(b,i) : b+12+16*i;
    return word(p) | ((uint64_t)word(p+4)<<32);
}
static size_t take_offset(const pp_take *t, uint32_t i) {
    return i==t->count ? t->size-4 : word(t->bytes+20+16*i);
}
static uint64_t take_at(const pp_take *t, uint32_t anchor, uint64_t us) {
    const uint8_t *p=t->bytes+take_offset(t,anchor)+12;
    uint64_t base=word(p) | ((uint64_t)word(p+4)<<32);
    return pp_internal_take_sample(base,us-take_time(t->bytes,anchor),t->hz);
}

pp_result pp_open_take(const pp_edition *e, uint32_t hz, const uint8_t *b, size_t n, pp_take *out) {
    if (!e || !out || !b || n<80 || (memcmp(b,"TK01",4) && memcmp(b,"TD01",4) && memcmp(b,"TC01",4)) ||
        !hz || hz>1000000 || word(b+8)!=hz)
        return PP_INVALID;
    if (n>PP_TAKE_BYTES || word(b+4)>65536) return PP_LIMIT;
    pp_take t={e,b,n,word(b+4),hz};
    if (!t.count || word(b+n-4)!=crc32(0,b,n-4)) return PP_INVALID;
    if (b[1]!='K') {
        pp_phase phases[64];
        pp_request q;
        if (!pp_internal_template_valid(b,n) ||
            pp_restore_request(e,b+16,word(b+12),phases,&q)) return PP_INVALID;
        *out=t;
        return PP_OK;
    }
    if (n<16+64*t.count || word(b+12) || word(b+16) || take_offset(&t,0)!=12+16*t.count)
        return PP_INVALID;
    uint32_t previous=0;
    for (uint32_t i=0;i<t.count;i++) {
        size_t begin=take_offset(&t,i), end=take_offset(&t,i+1);
        uint64_t us=take_time(b,i);
        uint32_t anchor=word(b+24+16*i);
        pp_phase phases[64];
        pp_request q;
        if (end>n-4 || end<begin+48 || (i && us<=take_time(b,i-1)) ||
            pp_restore_request(e,b+begin,end-begin,phases,&q)) return PP_INVALID;
        if (anchor!=i && (!i || anchor!=previous || q.sample!=take_at(&t,anchor,us)))
            return PP_INVALID;
        previous=anchor;
    }
    *out=t;
    return PP_OK;
}

pp_result pp_save_take_mark(const pp_take *t, uint64_t us, uint8_t *dst, size_t capacity) {
    if (!t || !t->bytes || t->size<80 || t->size>PP_TAKE_BYTES ||
        !dst || capacity<PP_TAKE_MARK_BYTES) return PP_INVALID;
    memcpy(dst,"TM01",4);
    put(dst+4,(uint32_t)us);
    put(dst+8,(uint32_t)(us>>32));
    file_digest(t->bytes,t->size,dst+12);
    put(dst+44,crc32(0,dst,44));
    return PP_OK;
}

pp_result pp_restore_take_mark(const pp_take *t, const uint8_t *src, size_t length, uint64_t *us) {
    if (!t || !t->bytes || t->size<80 || t->size>PP_TAKE_BYTES || !src || !us ||
        length!=PP_TAKE_MARK_BYTES || memcmp(src,"TM01",4) ||
        word(src+44)!=crc32(0,src,44)) return PP_INVALID;
    uint8_t hash[32];
    file_digest(t->bytes,t->size,hash);
    if (memcmp(hash,src+12,32)) return PP_INVALID;
    *us=word(src+4) | ((uint64_t)word(src+8)<<32);
    return PP_OK;
}

static uint32_t gallery_offset(const uint8_t *b, size_t n, const uint8_t *key, size_t len) {
    if (!b || n<156 || n>PP_GALLERY_MARK_MAX || word(b+n-4)!=crc32(0,b,n-4)) return 0;
    if (!key) {
        key=b+8;
        while (len<64 && key[len]) ++len;
    }
    uint32_t offset=pp_internal_gallery_find(b,n,key,len);
    if (!offset) return 0;
    for (size_t i=8+96;i<n-4;i+=144)
        if (word(b+i+44)!=crc32(0,b+i,44)) return 0;
    return offset;
}

pp_result pp_gallery_mark_advance(uint8_t *bytes, size_t n, uint64_t elapsed) {
    if (!gallery_offset(bytes,n,NULL,0)) return PP_INVALID;
    for (size_t i=8+96;i<n-4;i+=144) {
        uint8_t *m=bytes+i;
        uint64_t us=word(m+4) | ((uint64_t)word(m+8)<<32);
        us=pp_internal_take_sample(us,elapsed,1000000);
        put(m+4,(uint32_t)us);
        put(m+8,(uint32_t)(us>>32));
        put(m+44,crc32(0,m,44));
    }
    put(bytes+n-4,crc32(0,bytes,n-4));
    return PP_OK;
}

pp_result pp_gallery_mark_find(const uint8_t *b, size_t n, const char *key,
    const uint8_t *painting, size_t size, uint8_t mark[PP_TAKE_MARK_BYTES]) {
    if (!key || !painting || !mark || !size || size>36u*1024*1024) return PP_INVALID;
    size_t len=0;
    while (len<=64 && key[len]) ++len;
    if (!len || len>64) return PP_INVALID;
    uint32_t offset=gallery_offset(b,n,(const uint8_t *)key,len);
    if (!offset) return PP_INVALID;
    uint8_t digest[32];
    file_digest(painting,size,digest);
    if (memcmp(b+offset+64,digest,32)) return PP_INVALID;
    memcpy(mark,b+offset+96,PP_TAKE_MARK_BYTES);
    return PP_OK;
}

pp_result pp_take_at(const pp_take *t, uint64_t us, pp_phase storage[64], pp_request *out) {
    if (!t || !t->bytes || !t->edition || !t->count || !storage || !out) return PP_INVALID;
    uint32_t i=pp_internal_take_find(t->bytes,t->size,t->count,us);
    if (t->bytes[1]!='K') {
        pp_result rc=pp_restore_request(t->edition,t->bytes+16,word(t->bytes+12),storage,out);
        if (rc) return rc;
        out->sample=pp_internal_take_sample(out->sample,us,t->hz);
        if (i && t->bytes[1]=='C') {
            unsigned slot=0;
            for (unsigned j=0;j<out->phase_count;j++) if (storage[j].denominator) {
                uint64_t held=pp_internal_column_hold(t->bytes,t->size,i,slot++);
                if (held) storage[j]=(pp_phase){(uint32_t)held,(uint32_t)(held>>32)};
            }
        } else if (i) {
            const uint8_t *p=dense_row(t->bytes,i)+8;
            for (unsigned j=0;j<out->phase_count;j++) if (storage[j].denominator) {
                storage[j]=(pp_phase){word(p),word(p+4)};
                p+=8;
            }
        }
        return PP_OK;
    }
    size_t pos=take_offset(t,i);
    pp_result rc=pp_restore_request(t->edition,t->bytes+pos,take_offset(t,i+1)-pos,storage,out);
    if (!rc) out->sample=take_at(t,word(t->bytes+24+16*i),us);
    return rc;
}

pp_result pp_take_next(const pp_take *t, const pp_scene *s, uint64_t us, int events, uint64_t *next) {
    if (!s || !next || (events!=0 && events!=1)) return PP_INVALID;
    pp_phase storage[64];
    pp_request q;
    pp_result rc=pp_take_at(t,us,storage,&q);
    if (rc) return rc;
    uint64_t delta;
    rc=events ? pp_next_change(s,&q,&delta) : pp_next_visual_change(s,&q,&delta);
    if (rc) return rc;
    uint32_t i=pp_internal_take_find(t->bytes,t->size,t->count,us);
    uint64_t start=t->bytes[1]!='K' ? 0 : take_time(t->bytes,word(t->bytes+24+16*i));
    uint64_t wake=pp_internal_take_deadline(us,start,delta,t->hz);
    if (i+1<t->count) {
        uint64_t key=take_time(t->bytes,i+1);
        if (!wake || key<wake) wake=key;
    }
    *next=wake;
    return PP_OK;
}

// Blood bounds every record, checks ZIP32 fields and matches central records
// against local headers. No pathname is ever passed to the filesystem.
static int backup_part(const uint8_t *header, const char *name, const uint8_t **data, size_t *size) {
    size_t len=word(header+26);
    if (strlen(name)!=len || memcmp(name,header+30,len)) return 0;
    *data=header+30+len;
    *size=word(header+18);
    return word(header+14)==crc32(0,*data,*size);
}

static pp_result backup_index(const uint8_t *b, size_t n, const pp_limits *limits,
    pp_backup_member *out, size_t capacity, size_t *count, uint32_t *directory) {
    uint32_t offsets[257];
    if (!b || !count || !out || n>PP_BACKUP_BYTES) return PP_INVALID;
    *directory=pp_internal_archive(b,n,offsets);
    if (!*directory) return PP_INVALID;
    const uint8_t *position;
    size_t length;
    if (!backup_part(b,"position.tg",&position,&length) ||
        !gallery_offset(position,length,NULL,0)) return PP_INVALID;
    size_t members=word(position+4);
    if (members>capacity) return PP_LIMIT;
    pp_backup_member items[128];
    const uint8_t *rows[128];
    unsigned char seen[128]={0};
    for (unsigned i=0;i<members;i++) {
        const uint8_t *header=b+offsets[1+2*i];
        size_t len=word(header+26);
        if (len<8 || len>71) return PP_INVALID;
        pp_backup_member *item=&items[i];
        *item=(pp_backup_member){0};
        memcpy(item->key,header+34,len-7);
        uint32_t row=pp_internal_gallery_row(position,length,header+34,len-7);
        if (!row || seen[(row-8)/144]) return PP_INVALID;
        seen[(row-8)/144]=1;
        rows[i]=position+row;
        char name[80];
        int ref=!memcmp(header+30+len-3,".rf",3);
        snprintf(name,sizeof name,"%03u-%s.%s",i,item->key,ref?"rf":"pp");
        if (!backup_part(header,name,&item->painting,&item->painting_size)) return PP_INVALID;
        if (ref) {
            // Blood has already checked the target kind and expanded budget.
            if (item->painting_size!=1 || item->painting[0]>=i) return PP_INVALID;
            const pp_backup_member *original=&items[item->painting[0]];
            item->painting=original->painting;
            item->painting_size=original->painting_size;
        }
        snprintf(name,sizeof name,"%03u-%s.tk",i,item->key);
        if (!backup_part(b+offsets[2+2*i],name,&item->recording,&item->recording_size)) return PP_INVALID;
    }
    // A painting may have many different performances. Decode one group
    // at a time, retaining display order in items. A claimed identity only
    // selects candidates. Require exact bytes before sharing the decoder.
    for (size_t i=0;i<members;i++) {
        if (!rows[i]) continue;
        const pp_backup_member *first=&items[i];
        uint8_t digest[32];
        file_digest(first->painting,first->painting_size,digest);
        if (memcmp(rows[i]+64,digest,32)) return PP_INVALID;
        pp_scene *scene=NULL;
        pp_edition edition;
        pp_scene_info info;
        pp_result rc=pp_open_edition(first->painting,first->painting_size,first->painting_size,limits,NULL,&edition,&scene);
        if (rc) return rc;
        rc=pp_describe(scene,&info);
        for (size_t j=i;!rc && j<members;j++) {
            pp_backup_member *item=&items[j];
            if (j!=i && (!rows[j] || item->painting_size!=first->painting_size ||
                memcmp(rows[j]+64,digest,32) ||
                (item->painting!=first->painting &&
                 memcmp(item->painting,first->painting,item->painting_size)))) continue;
            pp_take recording;
            rc=pp_open_take(&edition,info.hz,item->recording,item->recording_size,&recording);
            if (!rc) rc=pp_restore_take_mark(&recording,rows[j]+96,PP_TAKE_MARK_BYTES,&item->us);
            rows[j]=NULL;
        }
        pp_close(scene);
        if (rc) return rc;
    }
    memcpy(out,items,members*sizeof *items);
    *count=members;
    return PP_OK;
}

pp_result pp_backup_open(const uint8_t *b, size_t n, const pp_limits *limits,
    pp_backup_member *out, size_t capacity, size_t *count) {
    uint32_t directory;
    return backup_index(b,n,limits,out,capacity,count,&directory);
}

pp_result pp_backup_advance(uint8_t *b, size_t n, const pp_limits *limits, uint64_t elapsed) {
    uint32_t directory;
    size_t count;
    pp_backup_member items[128];
    pp_result rc=backup_index(b,n,limits,items,128,&count,&directory);
    if (rc) return rc;
    // The first local header always names position.tg (11 bytes).
    size_t length=12+144*count;
    rc=pp_gallery_mark_advance(b+41,length,elapsed);
    if (rc) return rc;
    uint32_t crc=crc32(0,b+41,length);
    put(b+14,crc);
    put(b+directory+16,crc);
    return PP_OK;
}
