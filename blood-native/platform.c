// The bridge handles ABI-specific SDL events and byte I/O only. It never keeps
// Blood's slice pointers across a call. No scene instructions run here.
#define _GNU_SOURCE // memfd_create
#include <SDL3/SDL.h>
#include <dirent.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <zlib.h>
#include <unistd.h>
#include <sys/mman.h>
#include <openssl/sha.h>
#include <math.h>
#include "wallpaper.h"
#include "package-internal.h" // PP01 as libphasepaint reads it

// QFP and LFB1 use the 1720 x 720 plate. LFB2 supplies its own dimensions.
static int stage_w = 1720, stage_h = 720;
static SDL_FRect view = {0,0,1720,720}, target = {0,0,1720,720};

// An LFB2 window places its own frame. Others fit the whole painting.
static bool placed;

void pp_view(uint32_t w, uint32_t h) {
    placed = false;
    float scale = SDL_min(1720.f/w,720.f/h);
    view = (SDL_FRect){0,0,w,h};
    target = (SDL_FRect){(1720-w*scale)/2,(720-h*scale)/2,w*scale,h*scale};
}

double pp_sin(double x) { return sin(x); }

uint64_t pp_input(uint8_t *bytes, size_t capacity) {
    size_t n = fread(bytes,1,capacity,stdin);
    return ferror(stdin) || fgetc(stdin) != EOF ? 0 : n;
}

uint32_t pp_pack(const uint32_t *words, size_t capacity, uint64_t count) {
    if (!count || count > capacity || count > 8388608) return 0;
    int fd = dup(STDOUT_FILENO);
    if (fd < 0) return 0;
    gzFile stream = gzdopen(fd,"wb6");
    if (!stream) { close(fd); return 0; }
    int written = gzwrite(stream,words,count*4);
    return gzclose(stream) == Z_OK && written == (int)(count*4);
}

uint32_t pp_digest(const uint8_t *bytes, size_t capacity, uint64_t start,
                   uint64_t length, uint64_t hex) {
    if (start > capacity || length > capacity-start || hex > capacity || capacity-hex < 64) return 0;
    unsigned char digest[32];
    const char digits[] = "0123456789abcdef";
    if (!SHA256(bytes+start,length,digest)) return 0;
    for (unsigned i=0;i<32;i++)
        if (bytes[hex+2*i]!=digits[digest[i]>>4] || bytes[hex+2*i+1]!=digits[digest[i]&15]) return 0;
    return 1;
}

uint32_t pp_name(const uint32_t *words, size_t capacity, uint64_t at) {
    if (at >= capacity || words[at] > 48 || words[at] >= capacity-at) return 0;
    for (unsigned i=0;i<words[at];i++) if (putchar(words[at+1+i])==EOF) return 0;
    return putchar('\n')!=EOF;
}

static SDL_Window *window;
static SDL_Renderer *renderer;
static SDL_Texture *texture;
#define PACK_LIMIT 64
#define PACK_NAME 128
static char pack_names[PACK_LIMIT][PACK_NAME];
static uint32_t pack_count;
static bool pack_catalogued;
static bool pack_overflow;

static int compare_names(const void *a, const void *b) {
    return strcmp((const char *)a, (const char *)b);
}

static bool valid_pack_name(const char *name, size_t n) {
    if (!n || n >= PACK_NAME || name[0] < 'a' || name[0] > 'z') return false;
    for (size_t i = 1; i < n; i++)
        if (!((name[i] >= 'a' && name[i] <= 'z') ||
              (name[i] >= '0' && name[i] <= '9') || name[i] == '-')) return false;
    return true;
}

// A painting named on the command line is the whole catalogue. It answers to
// "demo", so every existing command can address it.
static char file_path[4096];
uint32_t pp_file(const uint8_t *name, size_t n) {
    if (!n || n >= sizeof(file_path) || memchr(name, 0, n)) return 0;
    memcpy(file_path, name, n);
    file_path[n] = '\0';
    memcpy(pack_names[0], "demo", 5);
    pack_count = 1;
    pack_catalogued = true;
    return 1;
}

static uint32_t catalogue(void) {
    if (pack_catalogued) return pack_count;
    pack_catalogued = true;
    const char *dir = getenv("PP_PACK_DIR");
    if (!dir) {
        memcpy(pack_names[0], "demo", 5);
        pack_count = 1;
        return pack_count;
    }
    DIR *handle = opendir(dir);
    if (!handle) return 0;
    struct dirent *entry;
    while ((entry = readdir(handle)) != NULL) {
        size_t length = strlen(entry->d_name);
        if (length <= 7 || strcmp(entry->d_name + length - 7, ".qfp.gz") != 0) continue;
        size_t stem = length - 7;
        if (!valid_pack_name(entry->d_name, stem)) continue;
        if (pack_count == PACK_LIMIT) { pack_overflow = true; break; }
        memcpy(pack_names[pack_count], entry->d_name, stem);
        pack_names[pack_count][stem] = '\0';
        pack_count++;
    }
    closedir(handle);
    if (pack_overflow) {
        pack_count = 0;
        memset(pack_names, 0, sizeof(pack_names));
        return 0;
    }
    qsort(pack_names, pack_count, sizeof(pack_names[0]), compare_names);
    for (uint32_t i = 0; i < pack_count; i++) if (strcmp(pack_names[i], "demo") == 0) {
        if (i != 0) {
            char demo[PACK_NAME];
            memcpy(demo, pack_names[i], sizeof(demo));
            memmove(pack_names[1], pack_names[0], i * sizeof(pack_names[0]));
            memcpy(pack_names[0], demo, sizeof(demo));
        }
        break;
    }
    return pack_count;
}

// Damage is relative to the last composed absolute sample, even after a stall.
// A reset, pack load or mismatched baseline requires a full transfer.
enum { BANDS = 30, MAX_RECTS = 24 };
static uint64_t uploaded = UINT64_MAX;
static bool force_full, report;
static int call_tiles = 48;
static uint64_t upload_bytes, upload_calls, upload_ns;

static bool transfer(const uint32_t *pixels, SDL_Rect *rect) {
    if (rect) pixels += rect->y * stage_w + rect->x;
    if (!SDL_UpdateTexture(texture, rect, pixels, stage_w*4)) return false;
    upload_bytes += rect ? 4*rect->w*rect->h : 4ull*stage_w*stage_h;
    upload_calls++;
    return true;
}

static bool upload(const uint32_t *pixels, const uint64_t *damage, uint64_t tick, uint64_t prior) {
    if (force_full || uploaded == UINT64_MAX) return transfer(pixels,NULL);
    if (uploaded == tick) return true;
    if (uploaded != prior) return transfer(pixels,NULL);

    // Partition adjacent dirty bands. A union across a whole diagonal can
    // cost nearly a frame. Price each SDL call in tile equivalents and
    // find the cheapest suffix for each starting row (at most 465 unions).
    int cost[BANDS+1] = {0}, end[BANDS];
    for (int first=BANDS-1; first>=0; first--) {
        if (damage[first] >> 54) return transfer(pixels,NULL);
        if (!damage[first]) { cost[first] = cost[first+1]; continue; }
        uint64_t bits = 0;
        for (int j=first; j<BANDS && damage[j]; j++) {
            bits |= damage[j];
            int runs = __builtin_popcountll(bits & ~(bits << 1));
            int price = cost[j+1] + (j-first+1)*__builtin_popcountll(bits) + call_tiles*runs;
            if (j == first || price <= cost[first]) {
                cost[first] = price;
                end[first] = j+1;
            }
        }
    }
    // Decide before issuing any calls, so fallback never transfers twice.
    SDL_Rect rects[MAX_RECTS];
    const int wide = (stage_w+53)/54, tall = (stage_h+BANDS-1)/BANDS;
    int count = 0, area = 0;
    for (int row = 0; row < BANDS;) {
        uint64_t bits = damage[row];
        int first = row++;
        if (!bits) continue;
        while (row < end[first]) bits |= damage[row++];
        for (int col = 0; bits; ) {
            if (count == MAX_RECTS) return transfer(pixels,NULL);
            while (!(bits & 1)) { bits >>= 1; col++; }
            int x = col*wide;
            while (bits & 1) { bits >>= 1; col++; }
            SDL_Rect r = {x, first*tall, SDL_min(col*wide, stage_w)-x, SDL_min(row*tall, stage_h)-first*tall};
            area += r.w*r.h;
            if (area >= stage_w*stage_h*4/5) return transfer(pixels,NULL);
            rects[count++] = r;
        }
    }
    for (int i = 0; i < count; i++)
        if (!transfer(pixels,&rects[i])) return false;
    return true;
}

// QFP2 is a reversible transport filter. Blood still validates every
// reconstructed QFP1 table. No block can allocate or seek outside the slab.
static size_t read_words(gzFile input, uint32_t *buffer, size_t capacity) {
    uint32_t table[256], planes[8192], header[2];
    if (capacity < 2 || gzread(input, header, 8) != 8) return 0;
    if (header[0] == 0x31504651 || header[0] == 0x3142464c || header[0] == 0x3242464c || header[0] == 0x3144464c ||
        header[0] == 0x3244464c || header[0] == 0x3143464c) {
        buffer[0] = header[0];
        buffer[1] = header[1];
        int bytes = gzread(input, buffer + 2, (unsigned)(4 * (capacity - 2)));
        return bytes > 0 && bytes % 4 == 0 ? 2 + bytes / 4 : 0;
    }
    if (header[0] != 0x32504651 || header[1] > 2048) return 0;
    uint32_t blocks = header[1];
    size_t used = 0;
    for (uint32_t b = 0; b < blocks; b++) {
        if (gzread(input, header, 8) != 8) return 0;
        uint32_t kind = header[0], n = header[1];
        if (!n || n > capacity - used) return 0;
        uint32_t *out = buffer + used;
        if (kind == 6) { // Reuse a previous ramp and rotate its 384-entry step table.
            uint32_t ref[2];
            if (n <= 384 || gzread(input, ref, 8) != 8 || ref[1] >= 384 ||
                ref[0] > used || n > used - ref[0]) return 0;
            uint32_t *source = buffer + ref[0];
            memcpy(out, source, (n - 384) * sizeof(*out));
            for (size_t j = n - 384; j < n; j++)
                out[j] = source[n - 384 + (j - (n - 384) + ref[1]) % 384];
        } else if (kind == 0 || kind == 5) { // verbatim or sorted addresses
            if (gzread(input, out, 4*n) != (int)(4*n)) return 0;
            if (kind == 5) for (uint32_t i = 1; i < n; i++) {
                if (!out[i] || out[i] > UINT32_MAX - out[i-1]) return 0;
                out[i] += out[i-1];
            }
        } else if (kind == 1 || kind == 2) { // expand byte indices or 16-bit words backwards
            if (kind == 1 && gzread(input, table, 1024) != 1024) return 0;
            unsigned char *p = (unsigned char *)out;
            if (gzread(input, p, kind*n) != (int)(kind*n)) return 0;
            for (uint32_t i = n; i-- > 0;)
                out[i] = kind == 1 ? table[p[i]] : p[2*i] + 256u*p[2*i+1];
        } else if (kind == 3 || kind == 4) { // LIFT triples or sprite commands
            if (n % kind || n / kind > 2048 || gzread(input, planes, 4*n) != (int)(4*n)) return 0;
            uint32_t rows = n / kind;
            for (uint32_t j = 0; j < kind; j++)
                for (uint32_t i = 0; i < rows; i++) out[i*kind+j] = planes[j*rows+i];
            // LIFT addresses may decrease between patches. Gaps are modulo 2^32.
            if (kind == 3) for (uint32_t i = 3; i < n; i += 3) out[i] += out[i-3];
        } else return 0;
        used += n;
    }
    return used;
}

static char program_id[65];
uint32_t pp_logging(void) { const char *p=getenv("PP_EVENT_LOG"); return p && *p; }

static bool pack_path(uint32_t scene, char path[4096]) {
    const char *dir = getenv("PP_PACK_DIR");
    const char *base = dir ? dir : SDL_GetBasePath();
    if (*file_path) memcpy(path, file_path, sizeof(file_path));
    else if (!base || snprintf(path, 4096, dir ? "%s/%s.qfp.gz" : "%s/../share/phasepaint/%s.qfp.gz",
                         base, pack_names[scene]) >= 4096)
        return false;
    return true;
}

// A named painting file is what libphasepaint opens: a program, raw or
// gzipped, alone or as the DATA of a PP01 package. Its framing is checked and
// removed here, and the bare program is read from memory.
static gzFile open_from(const char *path, size_t at) {
    int fd = open(path, O_RDONLY | O_CLOEXEC);
    if (fd < 0) return NULL;
    gzFile input = lseek(fd, at, SEEK_SET) == (off_t)at ? gzdopen(fd, "rb") : NULL;
    if (!input) close(fd);
    return input;
}

static gzFile open_bytes(const uint8_t *p, size_t n) {
    int fd = memfd_create("painting", MFD_CLOEXEC);
    if (fd < 0) return NULL;
    size_t done = 0;
    for (ssize_t wrote; done < n && (wrote = write(fd, p + done, n - done)) > 0;) done += wrote;
    gzFile input = done == n && !lseek(fd, 0, SEEK_SET) ? gzdopen(fd, "rb") : NULL;
    if (!input) close(fd);
    return input;
}

static bool painting_magic(const uint8_t *p, size_t n) {
    static const char *kinds[] = {"LFB1", "LFB2", "LFD1", "LFD2", "LFC1", "QFP1", "QFP2"};
    for (size_t i = 0; n >= 4 && i < sizeof kinds / sizeof *kinds; i++)
        if (!memcmp(p, kinds[i], 4)) return true;
    return false;
}

// zlib's file reader passes over whatever follows a member, and a painting may
// not be followed by anything. So one member is inflated here, to the size its
// last word gives, as the library does.
static uint8_t *inflate_member(const uint8_t *p, size_t n, size_t *size) {
    if (n < 18 || word(p + n - 4) > 35u << 20) return NULL;
    *size = word(p + n - 4);
    uint8_t *out = malloc(*size + 1);
    z_stream z = {.next_in = (Bytef *)p, .avail_in = n, .next_out = out, .avail_out = *size + 1};
    if (!out || inflateInit2(&z, 16 + MAX_WBITS) != Z_OK) { free(out); return NULL; }
    bool whole = inflate(&z, Z_FINISH) == Z_STREAM_END && !z.avail_in && z.total_out == *size;
    inflateEnd(&z);
    if (!whole) { free(out); return NULL; }
    return out;
}

// The checked content of one file. meta is a copy, and plain means the file
// was never a painting in any form, which deserves its own message.
typedef struct { uint8_t *program; size_t size, meta_length; uint8_t meta[8192]; bool plain; } framing;

static bool frame_file(const char *path, framing *f) {
    const size_t limit = 36u << 20; // As pp_open_media accepts.
    uint8_t *bytes = malloc(limit + 1);
    FILE *file = fopen(path, "rb");
    size_t n = bytes && file ? fread(bytes, 1, limit + 1, file) : 0;
    bool read = n && n <= limit && !ferror(file);
    if (file) fclose(file);
    const uint8_t *data = bytes, *meta = NULL;
    size_t size = n, meta_length = 0;
    bool ok = read && unwrap(&data, &size, &meta, &meta_length);
    bool gzip = ok && size >= 2 && data[0] == 31 && data[1] == 139;
    f->plain = read && !(n >= 4 && !memcmp(bytes, "PP01", 4)) && !painting_magic(bytes, n) &&
        !(n >= 2 && bytes[0] == 31 && bytes[1] == 139);
    if (ok && meta) memcpy(f->meta, meta, f->meta_length = meta_length);
    if (gzip) {
        f->program = inflate_member(data, size, &f->size);
    } else if (ok && painting_magic(data, size)) {
        memmove(bytes, data, f->size = size);
        f->program = bytes;
        bytes = NULL;
    }
    free(bytes);
    return f->program && painting_magic(f->program, f->size);
}

// META names one clock for each of the program's, in every layered form.
static bool metadata_fits(const framing *f, const uint32_t *program, size_t words) {
    static char title[769], names[64][49];
    return !f->meta_length || (words > 4 && program[4] <= 64 &&
        metadata(f->meta, f->meta_length, program[4], title, names));
}

// The largest LFB2 or LFC1 canvas in the catalogue, so its surface can be reserved
// before loading. Loading checks the same header again.
uint64_t pp_area(void) {
    uint64_t largest = 0;
    for (uint32_t i = 0; i < catalogue(); i++) {
        char path[4096];
        uint32_t header[3];
        uint8_t head[28];
        size_t at = 0;
        if (!pack_path(i, path)) continue;
        FILE *file = *file_path ? fopen(path, "rb") : NULL;
        if (file && fread(head, 1, sizeof head, file) == sizeof head && !memcmp(head, "PP01", 4) &&
            word(head + 24) <= 8192) at = 48 + word(head + 24);
        if (file) fclose(file);
        gzFile input = open_from(path, at);
        if (!input) continue;
        if (gzread(input, header, 12) == 12 && (header[0] == 0x3242464c || header[0] == 0x3244464c ||
                                                  header[0] == 0x3143464c))
            largest = SDL_max(largest, (uint64_t)header[1]*header[2]);
        gzclose(input);
    }
    return largest;
}

uint64_t pp_load(uint32_t scene, uint32_t *buffer, size_t capacity) {
    char path[4096];
    static framing f;
    if (scene >= catalogue() || capacity > 0x1000000 || !pack_path(scene, path)) return 0;
    f = (framing){0};
    bool named = *file_path;
    // A scene pack is gzip. A named file may take any of the library's forms.
    bool framed = !named || frame_file(path, &f);
    size_t words = 0;
    bool ok = false;
    if (framed) {
        gzFile input = named ? open_bytes(f.program, f.size) : open_from(path, 0);
        if (!input) { perror(path); free(f.program); return 0; }
        words = read_words(input, buffer, capacity);
        // Force the trailer read even when the last block filled its output exactly.
        int end = gzgetc(input), status;
        gzerror(input, &status);
        // A named file arrives bare. A pack must have been gzip.
        ok = words && end == -1 && status == Z_OK && gzeof(input) && (named || !gzdirect(input));
        if (!named) f.plain = gzdirect(input);
        ok = gzclose(input) == Z_OK && ok && metadata_fits(&f, buffer, words);
    } else if (access(path, R_OK)) {
        perror(path);
        return 0;
    }
    free(f.program);
    if (!ok) {
        // A file named on the command line deserves a reason.
        if (named) fprintf(stderr, f.plain ?
            "%s is not a finished painting. Open scenes and .living bundles in the Scene editor, or compile one with --compile 144.\n" :
            "%s is damaged, incomplete or not a painting.\n", file_path);
        return 0;
    }
    uploaded = UINT64_MAX;
    return words;
}

// Journal identity follows the validated painting, independent of transport.
uint32_t pp_identify(const uint32_t *buffer, size_t words) {
    unsigned char digest[32];
    if (!SHA256((const unsigned char *)buffer,words*4,digest)) return 0;
    for (int i=0;i<32;i++) snprintf(program_id+2*i,3,"%02x",(unsigned)digest[i]);
    return 1;
}

uint32_t pp_pack_count(void) { return catalogue(); }
uint32_t pp_demo_pack(void) {
    if (!catalogue()) return UINT32_MAX;
    for (uint32_t i = 0; i < pack_count; i++) if (strcmp(pack_names[i], "demo") == 0) return i;
    return UINT32_MAX;
}
uint32_t pp_set_scene(uint32_t scene) {
    if (scene >= catalogue()) return 0;
    if (wall_on) return 1;
    if (window && *file_path) {
        const char *slash = strrchr(file_path, '/');
        char title[256];
        snprintf(title, sizeof(title), "%s", slash ? slash + 1 : file_path);
        char *dot = strchr(title, '.');
        if (dot && dot != title) *dot = '\0';
        SDL_SetWindowTitle(window, title);
        // Open at the largest whole multiple that fits a 960-pixel square.
        float scale = SDL_min(960 / view.w, 960 / view.h);
        if (scale >= 1) scale = SDL_floorf(scale);
        // A long strip keeps a usable window, which pans and zooms.
        if (view.w * scale < 240 || view.h * scale < 240) SDL_SetWindowSize(window, 1290, 720);
        else SDL_SetWindowSize(window, (int)(view.w * scale), (int)(view.h * scale));
    } else if (window) SDL_SetWindowTitle(window, strcmp(pack_names[scene], "demo") == 0 ? "The Passing Light" : pack_names[scene]);
    return 1;
}

uint32_t pp_crop(const uint32_t *p, size_t n, uint32_t w, uint32_t h) {
    if (!w || !h || w > (uint32_t)stage_w || h > (uint32_t)stage_h || n < (size_t)(h-1)*stage_w+w) return 0;
    for (uint32_t y=0;y<h;y++) if (fwrite(p+(size_t)stage_w*y,4,w,stdout)!=w) return 0;
    return fflush(stdout)==0;
}

uint32_t pp_write(const uint32_t *p, size_t n) {
    return fwrite(p, 4, n, stdout) == n && fflush(stdout) == 0;
}

uint32_t pp_read(uint32_t *p, size_t n) { return fread(p,4,n,stdin) == n; }
uint32_t pp_eof(void) { return fgetc(stdin) == EOF && !ferror(stdin); }
uint64_t pp_now(void) { return wall_on ? wall_now() : SDL_GetTicksNS(); }

static int new_texture(void) {
    // Software updates are memory copies. Keep submissions coarser on GPU.
    call_tiles = SDL_strcmp(SDL_GetRendererName(renderer), "software") == 0 ? 12 : 48;
    uploaded = UINT64_MAX;
    texture = SDL_CreateTexture(renderer, SDL_PIXELFORMAT_RGBA32, SDL_TEXTUREACCESS_STREAMING, stage_w, stage_h);
    return texture && SDL_SetTextureScaleMode(texture, SDL_SCALEMODE_NEAREST)
        && SDL_SetTextureBlendMode(texture, SDL_BLENDMODE_NONE);
}

uint32_t pp_stage(uint32_t w, uint32_t h) {
    if ((int)w == stage_w && (int)h == stage_h) return 1;
    stage_w = w;
    stage_h = h;
    if (!renderer) return 1;
    SDL_DestroyTexture(texture);
    if (new_texture()) return 1;
    fprintf(stderr, "SDL: %s\n", SDL_GetError());
    return 0;
}

uint32_t pp_open(void) {
    // SDL refuses a normal-priority hint when the environment already
    // selects the same driver. Honour that selection on Wayland sessions.
    const char *driver = SDL_GetHint(SDL_HINT_VIDEO_DRIVER);
    if ((!driver || strcmp(driver, "wayland") != 0) &&
        !SDL_SetHint(SDL_HINT_VIDEO_DRIVER, "wayland")) goto error;
    // SDL blocks the screen saver by default. A wallpaper never should.
    if (wall_on) SDL_SetHint(SDL_HINT_VIDEO_ALLOW_SCREENSAVER, "1");
    if (!SDL_Init(SDL_INIT_VIDEO)) goto error;
    force_full = SDL_getenv("PP_FULL_UPLOAD") != NULL;
    report = SDL_getenv("PP_UPLOAD_REPORT") != NULL;
    window = wall_on ? wall_window() : SDL_CreateWindow("Phasepaint", 1290, 540,
                              SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY);
    if (!window) goto error;
    renderer = SDL_CreateRenderer(window, NULL);
    // A painting file fits itself to the real output in whole pixels.
    if (!renderer || (!*file_path && !wall_on &&
        !SDL_SetRenderLogicalPresentation(renderer,1720,720,SDL_LOGICAL_PRESENTATION_LETTERBOX))
        || !new_texture()) goto error;
    if (wall_on && !wall_attach()) return 0;
    fprintf(stderr, "Video %s, renderer %s\n", SDL_GetCurrentVideoDriver(),SDL_GetRendererName(renderer));
    return 1;
error:
    fprintf(stderr, "SDL: %s\n", SDL_GetError());
    return 0;
}

void pp_close(void) {
    if (report) fprintf(stderr, "upload_calls %llu bytes %llu ns %llu\n",
        (unsigned long long)upload_calls, (unsigned long long)upload_bytes, (unsigned long long)upload_ns);
    SDL_DestroyTexture(texture);
    SDL_DestroyRenderer(renderer);
    wall_close();
    SDL_DestroyWindow(window);
    SDL_Quit();
}

uint32_t pp_stats(void) {
    const char *value = getenv("PP_STATS");
    return !wall_on && value && SDL_strcmp(value, "1") == 0;
}

// Measure completed submission intervals, excluding the initial warmup frame.
// The stats layer is drawn after the artwork upload, never into scene pixels.
static struct {
    uint64_t since, frames, draw, submit;
    char line[96];
} stats;

static void sample(uint64_t start, uint64_t submitted, uint64_t end) {
    if (!stats.since) {
        stats.since = end;
        return;
    }
    stats.frames++;
    stats.draw += submitted - start;
    stats.submit += end - submitted;
    uint64_t elapsed = end - stats.since;
    if (elapsed < 500000000) return;
    double ms = 1e-6 / stats.frames;
    snprintf(stats.line, sizeof(stats.line), "%.1f FPS   Draw %.2f ms   SDL %.2f ms",
             stats.frames * 1e9 / elapsed, stats.draw * ms, stats.submit * ms);
    stats.since = end;
    stats.frames = stats.draw = stats.submit = 0;
}

static bool overlay(uint64_t tick, uint64_t hz) {
    char text[144];
    if (hz) {
        snprintf(text, sizeof(text), "%s   Target %u Hz   Tick %03u",
                 stats.line[0] ? stats.line : "Sampling...", (unsigned)hz, (unsigned)tick);
    } else {
        snprintf(text, sizeof(text), "Paused   Tick %03u", (unsigned)tick);
    }
    SDL_FRect box = {8, 8, 16 + 8 * SDL_strlen(text), 22};
    SDL_FRect art;
    if (!SDL_GetRenderLogicalPresentationRect(renderer, &art) || art.w <= 0) return false;
    // Keep at least one display pixel per glyph pixel when the line fits.
    float width = *file_path ? art.w : 1720.0f;
    float scale = SDL_min(width / (box.w + 16), SDL_max(2.0f, width / art.w));
    return SDL_SetRenderScale(renderer, scale, scale)
        && SDL_SetRenderDrawColor(renderer, 12, 21, 33, 255)
        && SDL_RenderFillRect(renderer, &box)
        && SDL_SetRenderDrawColor(renderer, 206, 247, 225, 255)
        && SDL_RenderDebugText(renderer, 16, 15, text)
        && SDL_SetRenderDrawColor(renderer, 0, 0, 0, 255)
        && SDL_SetRenderScale(renderer, 1, 1);
}

// A wallpaper's uneven scale blends only the seams between painted pixels,
// and a reduction blends them all.
static void wall_filter(float scale) {
    SDL_SetTextureScaleMode(texture, scale < 1 ? SDL_SCALEMODE_LINEAR :
        scale == SDL_floorf(scale) ? SDL_SCALEMODE_NEAREST : SDL_SCALEMODE_PIXELART);
}

// An opened file fills its window at a whole-number scale, so every painted
// pixel stays square. A window smaller than the painting shrinks it to fit.
static bool fit(void) {
    int w, h;
    if (!SDL_GetCurrentRenderOutputSize(renderer, &w, &h)) return false;
    float scale = SDL_min(w / view.w, h / view.h);
    if (wall_on) {
        // Cover the output and crop the overhang.
        scale = pp_wall_scale(w, h, view.w, view.h);
        wall_filter(scale);
    } else if (scale >= 1) scale = SDL_floorf(scale);
    target = (SDL_FRect){SDL_floorf((w - view.w * scale) / 2), SDL_floorf((h - view.h * scale) / 2),
                         view.w * scale, view.h * scale};
    return true;
}

// Where the picture goes on this output. An LFB2 view arrives already placed.
static bool place(void) {
    if (placed) {
        if (wall_on) wall_filter(target.w / view.w);
        return true;
    }
    return (!*file_path && !wall_on) || fit();
}

uint32_t pp_present(const uint32_t *pixels, size_t n, const uint64_t *damage, size_t bands, uint64_t start, uint64_t tick, uint64_t hz, uint64_t prior) {
    uint64_t submitted = start ? SDL_GetTicksNS() : 0;
    uint64_t before = report ? SDL_GetTicksNS() : 0;
    if (n == (size_t)stage_w*stage_h && bands == BANDS && upload(pixels,damage,tick,prior)) {
        if (report) upload_ns += SDL_GetTicksNS() - before;
        uploaded = tick;
    } else {
        uploaded = UINT64_MAX;
        return 0;
    }
    if (wall_on) wall_frame();
    if (place() && SDL_RenderClear(renderer)
        && SDL_RenderTexture(renderer, texture, &view, &target)
        && (!start || overlay(tick % 384, hz)) && SDL_RenderPresent(renderer)) {
        if (start && hz) sample(start, submitted, SDL_GetTicksNS());
        return 1;
    }
    fprintf(stderr, "SDL: %s\n", SDL_GetError());
    return 0;
}

// A moved view needs a whole upload even when the sample has not changed.
void pp_frame(uint32_t cols, uint32_t rows, int32_t x, int32_t y, uint32_t w, uint32_t h, uint32_t moved) {
    view = (SDL_FRect){0,0,cols,rows};
    target = (SDL_FRect){x,y,w,h};
    placed = true;
    if (moved) uploaded = UINT64_MAX;
}

// Screen pixels for camera arithmetic: the window, or the fixed logical plate.
void pp_output(uint32_t size[2], size_t n) {
    int w = 1720, h = 720;
    if (n < 2) return;
    if (*file_path && (!renderer || !SDL_GetCurrentRenderOutputSize(renderer, &w, &h))) w = h = 0;
    size[0] = w;
    size[1] = h;
}

// The pointer, the drag since it was last read and the wheel steps.
static int32_t pointer[5];
void pp_pointer(int32_t *out, size_t n) {
    if (n >= 5) memcpy(out, pointer, sizeof pointer);
    pointer[2] = pointer[3] = pointer[4] = 0;
}

uint32_t pp_fullscreen(void) {
    return SDL_SetWindowFullscreen(window, !(SDL_GetWindowFlags(window) & SDL_WINDOW_FULLSCREEN));
}

uint32_t pp_visible(void) {
    if (wall_on) return wall_ready();
    return !(SDL_GetWindowFlags(window) & (SDL_WINDOW_HIDDEN | SDL_WINDOW_MINIMIZED | SDL_WINDOW_OCCLUDED));
}

uint32_t pp_wait(int32_t timeout) {
    SDL_Event e;
    // The wait runs on a clock that stops in suspend and ignores clock changes.
    // Look at UTC at least once a minute.
    if (wall_on && (timeout < 0 || timeout > 60000)) timeout = 60000;
    if (timeout < 0) {
        if (!SDL_WaitEvent(&e)) return 7;
    } else if (!SDL_WaitEventTimeout(&e,timeout)) return 0;
    switch (e.type) {
    case SDL_EVENT_QUIT: case SDL_EVENT_WINDOW_CLOSE_REQUESTED: return 1;
    case SDL_EVENT_WINDOW_EXPOSED: case SDL_EVENT_WINDOW_SHOWN:
    case SDL_EVENT_WINDOW_RESTORED: case SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED:
        SDL_zero(stats);
        return 6;
    case SDL_EVENT_RENDER_DEVICE_RESET: case SDL_EVENT_RENDER_TARGETS_RESET:
        SDL_DestroyTexture(texture);
        return new_texture() ? 6 : 7;
    case SDL_EVENT_RENDER_DEVICE_LOST: return 7;
    case SDL_EVENT_KEY_DOWN:
        if (e.key.repeat) return 0;
        switch (e.key.key) {
        case SDLK_ESCAPE: case SDLK_Q: return 1;
        case SDLK_SPACE: SDL_zero(stats); return 2;
        case SDLK_F3: SDL_zero(stats); return 8;
        case SDLK_LEFT: return 9;
        case SDLK_RIGHT: return 10;
        case SDLK_F11: case SDLK_F: return 5;
        case SDLK_UP: return 11;
        case SDLK_DOWN: return 12;
        case SDLK_EQUALS: case SDLK_PLUS: case SDLK_KP_PLUS: return 13;
        case SDLK_MINUS: case SDLK_KP_MINUS: return 14;
        case SDLK_0: case SDLK_KP_0: case SDLK_HOME: return 15;
        }
        return 0;
    case SDL_EVENT_MOUSE_WHEEL:
        SDL_ConvertEventToRenderCoordinates(renderer, &e);
        pointer[0] = e.wheel.mouse_x;
        pointer[1] = e.wheel.mouse_y;
        pointer[4] += e.wheel.y > 0 ? 1 : e.wheel.y < 0 ? -1 : 0;
        return pointer[4] ? 16 : 0;
    case SDL_EVENT_MOUSE_MOTION:
        if (!(e.motion.state & SDL_BUTTON_LMASK)) return 0;
        SDL_ConvertEventToRenderCoordinates(renderer, &e);
        pointer[2] += e.motion.xrel;
        pointer[3] += e.motion.yrel;
        return pointer[2] || pointer[3] ? 17 : 0;
    }
    return 0;
}

// Optional local event journal. The digest covers decoded words, so two
// gzip encodings of the same program share a playback frontier.
#include <sys/file.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <inttypes.h>

uint32_t pp_record(const uint32_t *data, size_t n, uint64_t name, uint64_t sample) {
    const char *path = getenv("PP_EVENT_LOG");
    if (!path || !*path) return 1;
    if (name >= n || !data[name] || data[name] > 48 || data[name] >= n-name) return 0;
    char id[49];
    for (unsigned i=0;i<data[name];i++) id[i]=(char)data[name+1+i];
    id[data[name]]=0;
    int fd=open(path,O_NOFOLLOW|O_NONBLOCK|O_RDWR|O_APPEND|O_CREAT|O_CLOEXEC,0600);
    if (fd<0) return 0;
    struct stat st;
    if (flock(fd,LOCK_EX|LOCK_NB) || fstat(fd,&st) || !S_ISREG(st.st_mode) || st.st_size>1048576) {
        close(fd);
        return 0;
    }
    FILE *f=fdopen(fd,"a+");
    if (!f) { close(fd); return 0; }
    rewind(f);
    char line[160],key[65],prior[49],extra;
    uint64_t tick;
    bool seen=false;
    while (fgets(line,sizeof(line),f)) {
        if (!strchr(line,'\n') ||
            sscanf(line,"%64[0-9a-f] %48[a-z0-9-] %20" SCNu64 " %c",key,prior,&tick,&extra)!=3 ||
            strlen(key)!=64) { fclose(f); return 0; }
        if (!strcmp(key,program_id) && !strcmp(prior,id) && sample<=tick) seen=true;
    }
    int ok=!ferror(f);
    if (ok && !seen) {
        int count=snprintf(line,sizeof(line),"%s %s %" PRIu64 "\n",program_id,id,sample);
        ok=count>0 && count<(int)sizeof(line) && st.st_size+count<=1048576 &&
            fwrite(line,1,count,f)==(size_t)count && !fflush(f) && !fsync(fd);
    }
    return fclose(f)==0 && ok;
}
