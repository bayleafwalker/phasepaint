// CLI-only directory adapter. Paths are generated from bounded indices.
// Keep the selected wire bytes through validation, never reopen by pathname.
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#include "strings-json.h"
#include "collection-digest.h"

typedef struct {
    char digest[193], key[769];
    uint8_t *wire;
    size_t bytes;
    uint8_t view[PP_REQUEST_BYTES];
    size_t length;
} member;

typedef struct {
    char id[193];
    member items[128];
    int count, saved, order[128], current;
    int edit_count, keep_pair;
    char **edit;
} shelf;

static int literal(reader *r, const char *s) {
    size_t n = strlen(s);
    if ((size_t)(r->end-r->s)<n || memcmp(r->s,s,n)) return 0;
    r->s += n;
    return 1;
}

static int hex_digest(reader *r, char *out) {
    return text(r,out,64,0) && strlen(out)==64 && strspn(out,"0123456789abcdef")==64;
}

// Validate the builder's Unicode keys while preserving their original JSON
// spelling for comparison, including escaped controls and embedded NUL.
static int collection_key(reader *r, char *key) {
    uint8_t normalized[770];
    size_t n=0;
    take(r,'"');
    if (r->bad) return 0;
    const uint8_t *start=r->s;
    normalized[n++]='"';
    while (r->s<r->end && r->s-start<=768) {
        uint8_t c=*r->s++;
        if (c=='"') {
            size_t len=(size_t)(r->s-start)-1;
            if (!len) return 0;
            memcpy(key,start,len);
            key[len]=0;
            normalized[n++]='"';
            reader check={normalized,normalized+n,0,NULL};
            char decoded[385];
            return text(&check,decoded,128,0) && check.s==check.end;
        }
        if (c<32) return 0;
        if (c=='\\') {
            if (r->s==r->end) return 0;
            c=*r->s++;
            if (c=='u') {
                if (r->end-r->s<4) return 0;
                for (int i=0;i<4;i++) if (!r->s[i] || !strchr("0123456789abcdef",r->s[i])) return 0;
                if (r->s[0]!='0'||r->s[1]!='0'||r->s[2]>'1') return 0;
                r->s+=4;
            } else if (!c || !strchr("\"\\bfnrt",c)) return 0;
            c='.';
        }
        if (n>=sizeof normalized-1) return 0;
        normalized[n++]=c==127 ? '.' : c;
    }
    return 0;
}

// The builder emits the canonical rows verbatim. Recover the identity
// preimage in the already consumed header space without a second copy.
static int directory_json(shelf *book, uint8_t *data, size_t n) {
    reader r={data,data+n,0,NULL};
    static const char prefix[] = "[\"Phasepaint collection 1\",";
    if (!literal(&r,"{\"id\":") || !hex_digest(&r,book->id) || !literal(&r,",\"rows\":")) return 0;
    uint8_t *start=data+(r.s-data)-(sizeof prefix-1);
    memcpy(start,prefix,sizeof prefix-1);
    take(&r,'[');
    do {
        if (book->count==128) return 0;
        member *m=book->items+book->count;
        take(&r,'[');
        if (!collection_key(&r,m->key)) return 0;
        for (int j=0; j<book->count; ++j) if (!strcmp(m->key,book->items[j].key)) return 0;
        take(&r,',');
        if (!hex_digest(&r,m->digest)) return 0;
        take(&r,',');
        char camera[193];
        if (!literal(&r,"null") && !hex_digest(&r,camera)) return 0;
        take(&r,']');
        ++book->count;
        if (peek(&r)!=',') break;
        take(&r,',');
    } while (!r.bad);
    take(&r,']');
    if (r.bad || r.end-r.s!=1 || *r.s!='}') return 0;
    data[n-1]=']';
    return matches_digest(start,(size_t)(r.end-start),book->id);
}

static int index_value(reader *r) {
    int c=peek(r);
    if (c<'0' || c>'9') return -1;
    int i=*r->s++-'0';
    if (i) while (r->s<r->end && *r->s>='0' && *r->s<='9') {
        i=i*10+(*r->s++-'0');
        if (i>=128) return -1;
    }
    return i;
}

static int decode_view(reader *r, member *m) {
    static const char alphabet[]="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    char encoded[4844*3+1];
    if (!text(r,encoded,4844,0)) return 0;
    size_t n=strlen(encoded);
    if (!n || n%4) return 0;
    unsigned bits=0, value=0;
    size_t i=0;
    for (; i<n && encoded[i]!='='; ++i) {
        const char *pos=strchr(alphabet,encoded[i]);
        if (!pos) return 0;
        value=(value<<6)|(unsigned)(pos-alphabet);
        bits+=6;
        if (bits>=8) {
            if (m->length>=sizeof m->view) return 0;
            bits-=8;
            m->view[m->length++]=(uint8_t)(value>>bits);
        }
    }
    return n-i<=2 && strspn(encoded+i,"=")==n-i && !(value & ((1u<<bits)-1)) && m->length;
}

static int positions_json(shelf *book, uint8_t *data, size_t n) {
    reader r={data,data+n,0,NULL};
    unsigned fields=0;
    take(&r,'{');
    for (int j=0; j<4; ++j) {
        char name[25];
        if (j) take(&r,',');
        if (!text(&r,name,8,0)) return 0;
        take(&r,':');
        peek(&r);
        if (!strcmp(name,"id")) {
            char id[193];
            if (!hex_digest(&r,id) || strcmp(id,book->id)) return 0;
            fields|=1;
        } else if (!strcmp(name,"version")) {
            if (index_value(&r)!=1) return 0;
            fields|=2;
        } else if (!strcmp(name,"current")) {
            if (literal(&r,"null")) book->current=-1;
            else if ((book->current=index_value(&r))<0) return 0;
            fields|=4;
        } else if (!strcmp(name,"views")) {
            take(&r,'[');
            do {
                take(&r,'[');
                int i=index_value(&r);
                if (i<0 || i>=book->count || book->items[i].length) return 0;
                take(&r,',');
                if (!decode_view(&r,book->items+i)) return 0;
                book->order[book->saved++]=i;
                take(&r,']');
                if (peek(&r)!=',') break;
                take(&r,',');
            } while (!r.bad);
            take(&r,']');
            fields|=8;
        } else return 0;
    }
    take(&r,'}');
    return !r.bad && fields==15 && peek(&r)==-1 &&
           (book->current<0 || book->items[book->current].length);
}

// 3 means missing/unreadable media. Never recover from an allocation failure.
static int shelf_read(int dir, const char *name, size_t cap, uint8_t **out, size_t *n) {
    int fd=openat(dir,name,O_RDONLY|O_NONBLOCK|O_NOFOLLOW);
    if (fd<0) return errno==ENOENT || errno==ELOOP || errno==EACCES ? 3 : 1;
    struct stat st;
    if (fstat(fd,&st) || !S_ISREG(st.st_mode)) { close(fd); return 3; }
    if (st.st_size<0 || (uint64_t)st.st_size>cap) { close(fd); return 2; }
    *n=(size_t)st.st_size;
    uint8_t *data=malloc(*n+1);
    if (!data) { close(fd); return 1; }
    size_t offset=0;
    while (offset<*n) {
        ssize_t got=read(fd,data+offset,*n-offset);
        if (got<=0) { free(data); close(fd); return 1; }
        offset+=(size_t)got;
    }
    close(fd);
    *out=data;
    return 0;
}

// Called only after all surviving views have passed preflight. Preserve
// the visit order, which determines recovery when the active member is lost.
static int save_positions(const shelf *book) {
    static const char digits[]="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    if (printf("{\"version\":1,\"id\":\"%s\",\"current\":%d,\"views\":[",book->id,book->current)<0)
        return 1;
    int emitted=0;
    for (int j=0;j<book->saved;++j) {
        int i=book->order[j];
        const member *m=book->items+i;
        if (!m->bytes) continue;
        if (printf("%s[%d,\"",emitted++ ? "," : "",i)<0) return 1;
        char encoded[4*((PP_REQUEST_BYTES+2)/3)];
        size_t out=0;
        for (size_t k=0;k<m->length;k+=3) {
            size_t left=m->length-k;
            unsigned word=(unsigned)m->view[k]<<16;
            if (left>1) word|=(unsigned)m->view[k+1]<<8;
            if (left>2) word|=m->view[k+2];
            encoded[out++]=digits[word>>18];
            encoded[out++]=digits[(word>>12)&63];
            encoded[out++]=left>1 ? digits[(word>>6)&63] : '=';
            encoded[out++]=left>2 ? digits[word&63] : '=';
        }
        if (fwrite(encoded,1,out,stdout)!=out || fputs("\"]",stdout)==EOF) return 1;
    }
    return puts("]}")==EOF || fflush(stdout)!=0;
}

static int edit_collection(shelf *book, const uint8_t *wire, size_t length);
static int stream_collection(shelf *book, uint32_t limit);

static int select_member(int dir, shelf *book, int wanted, uint32_t limit, uint8_t **wire, size_t *length,
                         uint8_t *record, size_t *size) {
    size_t left=64u<<20;
    int selected=-1;
    for (int j=0; j<book->saved; ++j) {
        int i=book->order[j];
        member *m=&book->items[i];
        char path[16];
        snprintf(path,sizeof path,"%u.pp",(unsigned)i);
        uint8_t *data;
        size_t n;
        int rc=shelf_read(dir,path,left<(36u<<20)?left:(36u<<20),&data,&n);
        if (rc==3) continue;
        if (rc) return rc;
        left-=n;
        if (!matches_digest(data,n,m->digest)) { free(data); continue; }
        pp_scene *scene;
        pp_edition edition;
        pp_request q;
        pp_phase phases[64];
        pp_result result=pp_open_edition(data,n,n,NULL,NULL,&edition,&scene);
        if (result) { free(data); return result==PP_NOMEM ? 1 : 3; }
        result=pp_restore_request(&edition,m->view,m->length,phases,&q);
        const pp_panorama *world=pp_scene_panorama(scene);
        pp_panorama_work cost;
        if (!result && world) result=pp_panorama_estimate(world,&q,&cost);
        pp_close(scene);
        if (result) { free(data); return 2; }
        m->bytes=n;
        if (limit) {
            m->wire=data;
            if (selected<0 || i==book->current) selected=i;
        } else if (i==wanted || (wanted<0 && (selected<0 || i==book->current))) {
            free(*wire);
            *wire=data;
            *length=n;
            *size=m->length;
            memcpy(record,m->view,*size);
            selected=i;
        } else free(data);
    }
    if (selected<0) return 2;
    book->current=selected;
    if (limit) return stream_collection(book,limit);
    if (book->edit) return edit_collection(book,*wire,*length);
    return 0;
}

static int open_collection(const char *root, const char *positions, int wanted, uint32_t limit,
                           int edit_count, char **edit, int keep_pair, uint8_t **wire, size_t *length,
                           uint8_t *record, size_t *size) {
    int dir=open(root,O_RDONLY|O_DIRECTORY);
    if (dir<0) return 1;
    shelf *book=calloc(1,sizeof *book);
    uint8_t *data=NULL;
    size_t n;
    int rc=book ? shelf_read(dir,"collection.json",1u<<20,&data,&n) : 1;
    if (!rc && !directory_json(book,data,n)) rc=2;
    free(data);
    data=NULL;
    if (!rc) rc=shelf_read(AT_FDCWD,positions,1u<<20,&data,&n);
    if (!rc && !positions_json(book,data,n)) rc=2;
    free(data);
    if (book) { book->edit_count=edit_count; book->edit=edit; book->keep_pair=keep_pair; }
    if (!rc) rc=select_member(dir,book,wanted,limit,wire,length,record,size);
    if (rc || edit) { free(*wire); *wire=NULL; }
    if (rc) fputs("Could not resume collection.\n",stderr);
    if (book) for (int i=0;i<book->count;++i) free(book->items[i].wire);
    free(book);
    close(dir);
    return rc;
}
