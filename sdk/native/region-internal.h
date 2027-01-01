// PI01 selects whole motion envelopes, then restores PN01 paint order.
// A view is usable at any clock setting. No changes to the raster kernel.
enum { PI_MAX=8<<20, PI_PROGRAM=3<<20, PI_PAGE=512<<10 };
typedef struct { const uint8_t *ptr; size_t len; } pi_slice;
typedef struct { int l,t,r,b; } pi_box;
typedef struct { int side; pi_slice transform; pi_box path; } pi_group;
typedef struct { int group,ordinal; pi_slice shape; } pi_item;
typedef struct {
    int side;
    pi_box box;
    size_t start,n,decoded;
    uint32_t crc;
    uint8_t *data;
} pi_page;
typedef struct {
    pi_slice head,mirror;
    int width,height,line,reach,groups,items,pages;
    pi_group group[2048];
    pi_item item[20000];
    pi_page page[4096];
    uint8_t used[20000];
} pi_index;

static pp_result pi_section(pp_read_at read_at,void *ctx,pi_page *p) {
    uint8_t *buf=malloc(p->n);
    if (!buf) return PP_NOMEM;
    pp_result rc=read_at(ctx,p->start,buf,p->n);
    if (!rc && crc32(0,buf,p->n)!=p->crc) rc=PP_INVALID;
    if (!rc && p->n>=2 && buf[0]==31 && buf[1]==139) {
        p->data=malloc(p->decoded);
        if (!p->data) rc=PP_NOMEM;
        else {
            inflater in={.z={.next_in=buf,.avail_in=p->n},.size=p->decoded};
            int init=inflateInit2(&in.z,16+MAX_WBITS);
            if (init!=Z_OK) rc=init==Z_MEM_ERROR?PP_NOMEM:PP_INVALID;
            else {
                rc=read_exact(&in,p->data,p->decoded);
                if (!rc) rc=read_exact(&in,NULL,0);
                inflateEnd(&in.z);
            }
        }
    } else if (!rc && p->n==p->decoded) {
        p->data=buf;
        return PP_OK;
    } else if (!rc) rc=PP_INVALID;
    free(buf);
    return rc;
}

static int64_t pi_int(reader *r,int64_t low,int64_t high) {
    int neg=peek(r)=='-';
    if (neg) ++r->s;
    if (r->bad || r->s==r->end || *r->s<'0' || *r->s>'9') { r->bad=1; return 0; }
    int64_t x=*r->s++-'0';
    if (x) while (r->s<r->end && *r->s>='0' && *r->s<='9') {
        x=x*10+(*r->s++-'0');
        if (x>UINT32_MAX) { r->bad=1; return 0; }
    }
    if (neg) x=-x;
    if (x<low || x>high) { r->bad=1; return 0; }
    return x;
}
static int64_t pi_field(reader *r,int64_t low,int64_t high) {
    take(r,',');
    return pi_int(r,low,high);
}
static void pi_extend(pi_box *b,int x,int y) {
    if (x<b->l) b->l=x;
    if (x>b->r) b->r=x;
    if (y<b->t) b->t=y;
    if (y>b->b) b->b=y;
}
static pi_box pi_empty(void) { return (pi_box){9000000,9000000,-9000000,-9000000}; }
static pi_box pi_points(reader *r,int fixed) {
    pi_box b=pi_empty();
    for (int j=0;;++j) {
        if (j>=64) { r->bad=1; break; }
        int x=pi_int(r,-4000000,4000000);
        int y=pi_field(r,-4000000,4000000);
        if (!j || !fixed) pi_extend(&b,x,y);
        if (r->bad || peek(r)!=',') break;
        take(r,',');
    }
    take(r,']');
    return b;
}
// Only the clock and paint arrays are skipped. The PN01 parser checks
// their full grammar before any shape pages are requested.
static void pi_array(reader *r) {
    take(r,'[');
    int depth=1;
    while (!r->bad && depth) {
        int c=peek(r);
        if (c<0) { r->bad=1; break; }
        if (c=='"') {
            char name[145];
            if (!text(r,name,48,1)) r->bad=1;
        } else {
            ++r->s;
            if (c=='[' && ++depth>2) r->bad=1;
            if (c==']') --depth;
        }
    }
}
static int pi_directory(pi_index *d,pi_page *header,size_t length,pp_rect64 v) {
    reader r={header->data,header->data+header->decoded,0,NULL};
    take(&r,'[');
    const uint8_t *start=r.s;
    take(&r,'[');
    char title[481];
    if (!text(&r,title,160,0)) return 0;
    int w=pi_field(&r,1,4000000);
    int h=pi_field(&r,1,4000000);
    if (r.bad || !v.width || !v.height || v.x>=(unsigned)w || v.y>=(unsigned)h ||
        v.width>w-v.x || v.height>h-v.y) return 0;
    d->width=w; d->height=h;
    pi_field(&r,1,240);
    take(&r,','); pi_array(&r);
    take(&r,','); pi_array(&r);
    take(&r,',');
    d->head=(pi_slice){start,r.s-start};
    take(&r,'['); take(&r,']'); take(&r,',');
    start=r.s;
    if (peek(&r)=='[') {
        take(&r,'[');
        d->line=pi_int(&r,1,h-1);
        pi_field(&r,0,31);
        d->reach=(3*pi_field(&r,0,w)+1)/2;
        pi_field(&r,1,h);
        take(&r,']');
    } else {
        take(&r,'n'); take(&r,'u'); take(&r,'l'); take(&r,'l');
    }
    d->mirror=(pi_slice){start,r.s-start};
    take(&r,','); take(&r,'['); take(&r,']'); take(&r,']');
    take(&r,','); take(&r,'[');
    if (peek(&r)!=']') do {
        if (r.bad || d->groups>=2048) return 0;
        pi_group *g=d->group+d->groups++;
        take(&r,'[');
        g->side=pi_int(&r,6,8);
        if (g->side==7) return 0;
        take(&r,',');
        start=r.s;
        int clock=pi_int(&r,-1,31);
        pi_field(&r,0,10000000);
        take(&r,','); take(&r,'[');
        g->path=pi_points(&r,clock==-1);
        g->transform=(pi_slice){start,r.s-start};
        take(&r,']');
        if (peek(&r)!=',') break;
        take(&r,',');
    } while (1);
    take(&r,']'); take(&r,','); take(&r,'[');
    size_t offset=16+header->n,total=0;
    if (peek(&r)!=']') do {
        if (r.bad || d->pages>=4096) return 0;
        pi_page *p=d->page+d->pages++;
        take(&r,'[');
        p->side=pi_int(&r,6,8);
        p->box.l=pi_field(&r,-8000000,8000000);
        p->box.t=pi_field(&r,-8000000,8000000);
        p->box.r=pi_field(&r,p->box.l,8000000);
        p->box.b=pi_field(&r,p->box.t,8000000);
        p->start=offset;
        p->n=pi_field(&r,1,PI_PAGE);
        p->decoded=pi_field(&r,p->n,PI_PAGE);
        p->crc=pi_field(&r,0,UINT32_MAX);
        take(&r,']');
        if (r.bad || p->side==7 || (offset+=p->n)>length || (total+=p->decoded)>PI_MAX) return 0;
        if (peek(&r)!=',') break;
        take(&r,',');
    } while (1);
    take(&r,']'); take(&r,']');
    return !r.bad && r.s==r.end && offset==length;
}

static int pi_selected(const pi_index *d,const pi_page *p,pp_rect64 v) {
    int x=v.x,y=v.y,right=x+v.width,bottom=y+v.height;
    pi_box b=p->box;
    if (b.r>x && b.l<right && b.b>y && b.t<bottom) return 1;
    if (!d->line || p->side!=6 || bottom<=d->line) return 0;
    int top=y>d->line?y:d->line;
    return b.r>x-d->reach && b.l<right+d->reach &&
           b.b>2*d->line-bottom && b.t<2*d->line-top;
}

static int pi_rows(pi_index *d,pi_page *p) {
    reader r={p->data,p->data+p->decoded,0,NULL};
    pi_box extent=pi_empty();
    take(&r,'[');
    for (int j=0;;++j) {
        if (j>=256 || d->items>=20000) return 0;
        pi_item *item=d->item+d->items++;
        take(&r,'[');
        item->group=pi_int(&r,0,d->groups-1);
        item->ordinal=pi_field(&r,0,19999);
        if (r.bad || d->used[item->ordinal]) return 0;
        d->used[item->ordinal]=1;
        pi_group *g=d->group+item->group;
        if (g->side!=p->side) return 0;
        take(&r,',');
        const uint8_t *start=r.s;
        take(&r,'[');
        pi_int(&r,0,2047); pi_field(&r,0,2); take(&r,',');
        pi_box b=pi_points(&r,0);
        pi_extend(&extent,b.l+g->path.l,b.t+g->path.t);
        pi_extend(&extent,b.r+g->path.r,b.b+g->path.b);
        item->shape=(pi_slice){start,r.s-start};
        take(&r,']');
        if (r.bad) return 0;
        if (peek(&r)!=',') break;
        take(&r,',');
    }
    take(&r,']');
    return !r.bad && r.s==r.end && extent.l==p->box.l && extent.r==p->box.r &&
           extent.t==p->box.t && extent.b==p->box.b;
}
static int pi_compare(const void *a,const void *b) {
    const pi_item *x=a,*y=b;
    return x->group==y->group?x->ordinal-y->ordinal:x->group-y->group;
}
static pp_result pi_assemble(pi_index *d,int probe,uint8_t *dst,size_t cap,size_t *written) {
    size_t n=0;
#define PI_APPEND(bytes,len) do { size_t k=(len); if (k>cap-n) return PP_LIMIT; \
    memcpy(dst+n,(bytes),k); n+=k; } while (0)
#define PI_TEXT(s) PI_APPEND(s,sizeof(s)-1)
    PI_TEXT("PN01");
    PI_APPEND(d->head.ptr,d->head.len);
    for (int side=6;side<=8;side+=2) {
        if (side==8) {
            PI_TEXT(",");
            PI_APPEND(d->mirror.ptr,d->mirror.len);
            PI_TEXT(",");
        }
        PI_TEXT("[");
        int first=1,at=0;
        for (int i=0;i<d->groups;++i) {
            pi_group *g=d->group+i;
            if (g->side!=side) continue;
            while (at<d->items && d->item[at].group<i) ++at;
            if (!probe && (at==d->items || d->item[at].group!=i)) continue;
            if (!first) PI_TEXT(",");
            first=0;
            PI_TEXT("[");
            PI_APPEND(g->transform.ptr,g->transform.len);
            PI_TEXT(",[");
            if (probe) PI_TEXT("[0,0,0,0,1,1]");
            else {
                int begin=at;
                while (at<d->items && d->item[at].group==i) {
                    if (at!=begin) PI_TEXT(",");
                    PI_APPEND(d->item[at].shape.ptr,d->item[at].shape.len);
                    ++at;
                }
            }
            PI_TEXT("]]");
        }
        PI_TEXT("]");
    }
    PI_TEXT("]");
#undef PI_TEXT
#undef PI_APPEND
    pp_panorama *world=NULL;
    pp_result rc=pp_panorama_open(dst,n,&world);
    if (!rc) {
        pp_panorama_close(world);
        if (!probe) *written=n;
    }
    return rc;
}

// Check horizontal interval coverage at every strip boundary. All inputs
// have already been checked against the world, so endpoints fit in u32.
static int ps_layout(pi_index *d,const uint8_t *table,unsigned count,pp_rect64 v,
                     size_t offset,size_t length) {
    pp_rect64 boxes[128];
    for (unsigned i=0;i<count;i++,table+=16) {
        pp_rect64 b={word(table),word(table+4),word(table+8),word(table+12)};
        if (!b.width || !b.height || b.x+b.width>(unsigned)d->width ||
            b.y+b.height>(unsigned)d->height) return 0;
        boxes[i]=b;
    }
    if (!pp_coverage_contains(boxes,count,v)) return 0;
    for (int i=0;i<d->pages;i++) {
        pi_page *p=d->page+i;
        unsigned j=0;
        while (j<count && !pi_selected(d,p,boxes[j])) j++;
        if (j==count) {
            if (pi_selected(d,p,v)) return 0;
            continue;
        }
        p->start=offset;
        offset+=p->n;
    }
    return offset==length;
}

pp_result pp_read_region(pp_read_at read_at,void *ctx,size_t length,size_t max_read,
                         pp_rect64 rect,uint8_t *dst,size_t capacity,size_t *written) {
    if (!written) return PP_INVALID;
    *written=0;
    if (!read_at || !dst || length<16 || length>PI_MAX+2064) return PP_INVALID;
    if (max_read<16) return PP_LIMIT;
    uint8_t bytes[16];
    pp_result rc=read_at(ctx,0,bytes,16);
    if (rc) return rc;
    size_t logical=length,prefix=0;
    uint8_t table[128*16];
    unsigned count=0;
    if (!memcmp(bytes,"PS01",4)) {
        count=word(bytes+4);
        logical=word(bytes+8);
        if (!count || count>128 || logical<16) return PP_INVALID;
        prefix=16+count*16;
        if (prefix+16>length) return PP_INVALID;
        if (prefix+16>max_read) return PP_LIMIT;
        rc=read_at(ctx,16,table,count*16);
        if (rc) return rc;
        if (word(bytes+12)!=crc32(0,table,count*16)) return PP_INVALID;
        rc=read_at(ctx,prefix,bytes,16);
        if (rc) return rc;
    }
    if (logical>PI_MAX) return PP_INVALID;
    pi_page header={.start=prefix+16,.n=word(bytes+4),.decoded=word(bytes+8),.crc=word(bytes+12)};
    if (memcmp(bytes,"PI01",4) || !header.n || header.n>length-prefix-16 ||
        header.decoded<header.n || header.decoded>PI_PROGRAM) return PP_INVALID;
    size_t total=prefix+16+header.n;
    if (total>max_read) return PP_LIMIT;
    pi_index *d=calloc(1,sizeof *d);
    if (!d) return PP_NOMEM;
    rc=pi_section(read_at,ctx,&header);
    if (!rc && !pi_directory(d,&header,logical,rect)) rc=PP_INVALID;
    if (!rc && count && !ps_layout(d,table,count,rect,total,length)) rc=PP_INVALID;
    if (!rc) {
        uint8_t *probe=malloc(PI_PROGRAM);
        rc=probe?pi_assemble(d,1,probe,PI_PROGRAM,written):PP_NOMEM;
        free(probe);
    }
    for (int i=0;!rc && i<d->pages;++i)
        if (pi_selected(d,d->page+i,rect) && (total+=d->page[i].n)>max_read) rc=PP_LIMIT;
    for (int i=0;!rc && i<d->pages;++i) {
        pi_page *p=d->page+i;
        if (!pi_selected(d,p,rect)) continue;
        rc=pi_section(read_at,ctx,p);
        if (!rc && !pi_rows(d,p)) rc=PP_INVALID;
    }
    if (!rc) {
        qsort(d->item,d->items,sizeof *d->item,pi_compare);
        rc=pi_assemble(d,0,dst,capacity,written);
    }
    for (int i=0;i<d->pages;++i) free(d->page[i].data);
    free(header.data);
    free(d);
    return rc;
}

pp_result pp_read_covered_region(pp_read_at read_at,void *ctx,size_t length,size_t max_read,
                                 pp_rect64 rect,uint8_t *dst,size_t capacity,size_t *written) {
    if (!written) return PP_INVALID;
    *written=0;
    if (!dst) return PP_INVALID;
    if (capacity<20) return PP_LIMIT;
    size_t n;
    pp_result rc=pp_read_region(read_at,ctx,length,max_read,rect,dst+20,capacity-20,&n);
    if (rc) return rc;
    memcpy(dst,"PV01",4);
    put(dst+4,rect.x);
    put(dst+8,rect.y);
    put(dst+12,rect.width);
    put(dst+16,rect.height);
    *written=n+20;
    return PP_OK;
}
