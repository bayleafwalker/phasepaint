// The bridge handles ABI-specific SDL events and byte I/O only. It never keeps
// Blood's slice pointers across a call. No scene instructions run here.
#include <SDL3/SDL.h>
#include <dirent.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <zlib.h>
#include <unistd.h>
#include <openssl/sha.h>
#include <math.h>

static SDL_FRect view = {0,0,1720,720}, target = {0,0,1720,720};

void pp_view(uint32_t w, uint32_t h) {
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
enum { WIDTH = 1720, HEIGHT = 720, BANDS = 30, MAX_RECTS = 24 };
static uint64_t uploaded = UINT64_MAX;
static bool force_full, report;
static int call_tiles = 48;
static uint64_t upload_bytes, upload_calls, upload_ns;

static bool transfer(const uint32_t *pixels, SDL_Rect *rect) {
    if (rect) pixels += rect->y * WIDTH + rect->x;
    if (!SDL_UpdateTexture(texture, rect, pixels, WIDTH*4)) return false;
    upload_bytes += rect ? 4*rect->w*rect->h : 4*WIDTH*HEIGHT;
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
    int count = 0, area = 0;
    for (int row = 0; row < BANDS;) {
        uint64_t bits = damage[row];
        int first = row++;
        if (!bits) continue;
        while (row < end[first]) bits |= damage[row++];
        for (int col = 0; bits; ) {
            if (count == MAX_RECTS) return transfer(pixels,NULL);
            while (!(bits & 1)) { bits >>= 1; col++; }
            int x = col*32;
            while (bits & 1) { bits >>= 1; col++; }
            SDL_Rect r = {x, first*24, SDL_min(col*32, WIDTH)-x, (row-first)*24};
            area += r.w*r.h;
            if (area >= WIDTH*HEIGHT*4/5) return transfer(pixels,NULL);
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
    if (header[0] == 0x31504651 || header[0] == 0x3142464c || header[0] == 0x3144464c) {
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

uint64_t pp_load(uint32_t scene, uint32_t *buffer, size_t capacity) {
    if (scene >= catalogue() || capacity > 0x1000000) return 0;
    char path[4096];
    const char *dir = getenv("PP_PACK_DIR");
    const char *base = dir ? dir : SDL_GetBasePath();
    if (!base || snprintf(path, sizeof(path), dir ? "%s/%s.qfp.gz" : "%s/../share/phasepaint/%s.qfp.gz",
                         base, pack_names[scene]) >= (int)sizeof(path))
        return 0;
    gzFile input = gzopen(path, "rb");
    if (!input) { perror(path); return 0; }
    size_t words = read_words(input, buffer, capacity);
    // Force the trailer read even when the last block filled its output exactly.
    int end = gzgetc(input), status;
    gzerror(input, &status);
    int ok = words && end == -1 && status == Z_OK && gzeof(input) && !gzdirect(input);
    if (gzclose(input) != Z_OK || !ok) return 0;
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
    if (window) SDL_SetWindowTitle(window, strcmp(pack_names[scene], "demo") == 0 ? "The Passing Light" : pack_names[scene]);
    return 1;
}

uint32_t pp_crop(const uint32_t *p, size_t n, uint32_t w, uint32_t h) {
    if (!w || !h || w > WIDTH || h > HEIGHT || n < (h-1)*WIDTH+w) return 0;
    for (uint32_t y=0;y<h;y++) if (fwrite(p+WIDTH*y,4,w,stdout)!=w) return 0;
    return fflush(stdout)==0;
}

uint32_t pp_write(const uint32_t *p, size_t n) {
    return fwrite(p, 4, n, stdout) == n && fflush(stdout) == 0;
}

uint32_t pp_read(uint32_t *p, size_t n) { return fread(p,4,n,stdin) == n; }
uint32_t pp_eof(void) { return fgetc(stdin) == EOF && !ferror(stdin); }
uint64_t pp_now(void) { return SDL_GetTicksNS(); }

static int new_texture(void) {
    // Software updates are memory copies. Keep submissions coarser on GPU.
    call_tiles = SDL_strcmp(SDL_GetRendererName(renderer), "software") == 0 ? 12 : 48;
    uploaded = UINT64_MAX;
    texture = SDL_CreateTexture(renderer, SDL_PIXELFORMAT_RGBA32, SDL_TEXTUREACCESS_STREAMING, 1720, 720);
    return texture && SDL_SetTextureScaleMode(texture, SDL_SCALEMODE_NEAREST)
        && SDL_SetTextureBlendMode(texture, SDL_BLENDMODE_NONE);
}

uint32_t pp_open(void) {
    // SDL refuses a normal-priority hint when the environment already
    // selects the same driver. Honour that selection on Wayland sessions.
    const char *driver = SDL_GetHint(SDL_HINT_VIDEO_DRIVER);
    if ((!driver || strcmp(driver, "wayland") != 0) &&
        !SDL_SetHint(SDL_HINT_VIDEO_DRIVER, "wayland")) goto error;
    if (!SDL_Init(SDL_INIT_VIDEO)) goto error;
    force_full = SDL_getenv("PP_FULL_UPLOAD") != NULL;
    report = SDL_getenv("PP_UPLOAD_REPORT") != NULL;
    window = SDL_CreateWindow("Phasepaint", 1290, 540,
                              SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY);
    if (!window) goto error;
    renderer = SDL_CreateRenderer(window, NULL);
    if (!renderer || !SDL_SetRenderLogicalPresentation(renderer,1720,720,SDL_LOGICAL_PRESENTATION_LETTERBOX)
        || !new_texture()) goto error;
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
    SDL_DestroyWindow(window);
    SDL_Quit();
}

uint32_t pp_stats(void) {
    const char *value = getenv("PP_STATS");
    return value && SDL_strcmp(value, "1") == 0;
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
    float scale = SDL_min(1720.0f / (box.w + 16), SDL_max(2.0f, 1720.0f / art.w));
    return SDL_SetRenderScale(renderer, scale, scale)
        && SDL_SetRenderDrawColor(renderer, 12, 21, 33, 255)
        && SDL_RenderFillRect(renderer, &box)
        && SDL_SetRenderDrawColor(renderer, 206, 247, 225, 255)
        && SDL_RenderDebugText(renderer, 16, 15, text)
        && SDL_SetRenderDrawColor(renderer, 0, 0, 0, 255)
        && SDL_SetRenderScale(renderer, 1, 1);
}

uint32_t pp_present(const uint32_t *pixels, size_t n, const uint64_t *damage, size_t bands, uint64_t start, uint64_t tick, uint64_t hz, uint64_t prior) {
    uint64_t submitted = start ? SDL_GetTicksNS() : 0;
    uint64_t before = report ? SDL_GetTicksNS() : 0;
    if (n == WIDTH*HEIGHT && bands == BANDS && upload(pixels,damage,tick,prior)) {
        if (report) upload_ns += SDL_GetTicksNS() - before;
        uploaded = tick;
    } else {
        uploaded = UINT64_MAX;
        return 0;
    }
    if (SDL_RenderClear(renderer)
        && SDL_RenderTexture(renderer, texture, &view, &target)
        && (!start || overlay(tick % 384, hz)) && SDL_RenderPresent(renderer)) {
        if (start && hz) sample(start, submitted, SDL_GetTicksNS());
        return 1;
    }
    fprintf(stderr, "SDL: %s\n", SDL_GetError());
    return 0;
}

uint32_t pp_fullscreen(void) {
    return SDL_SetWindowFullscreen(window, !(SDL_GetWindowFlags(window) & SDL_WINDOW_FULLSCREEN));
}

uint32_t pp_visible(void) {
    return !(SDL_GetWindowFlags(window) & (SDL_WINDOW_HIDDEN | SDL_WINDOW_MINIMIZED | SDL_WINDOW_OCCLUDED));
}

uint32_t pp_wait(int32_t timeout) {
    SDL_Event e;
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
        }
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
