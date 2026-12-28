// The bridge handles ABI-specific SDL events and byte I/O only. It never keeps
// Blood's slice pointers across a call. No scene instructions run here.
#include <SDL3/SDL.h>
#include <dirent.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <zlib.h>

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

// The texture persists across presents. Changes are relative to the preceding
// pose only. Losing the texture, loading a pack or seeking invalidates it.
enum { WIDTH = 1720, HEIGHT = 720, BANDS = 30, MAX_RECTS = 24 };
static uint64_t uploaded = UINT64_MAX;
static bool force_full, report;
static uint64_t upload_bytes, upload_calls, upload_ns;

static bool transfer(const uint32_t *pixels, SDL_Rect *rect) {
    if (rect) pixels += rect->y * WIDTH + rect->x;
    if (!SDL_UpdateTexture(texture, rect, pixels, WIDTH*4)) return false;
    upload_bytes += rect ? 4*rect->w*rect->h : 4*WIDTH*HEIGHT;
    upload_calls++;
    return true;
}

static bool upload(const uint32_t *pixels, const uint64_t *damage, uint64_t tick) {
    if (force_full || uploaded == UINT64_MAX) return transfer(pixels,NULL);
    if (uploaded == tick) return true;
    if ((uploaded+1)%384 != tick) return transfer(pixels,NULL);

    // Combine neighbouring bands vertically and adjacent tiles horizontally.
    // Decide before issuing any calls, so fallback never transfers twice.
    SDL_Rect rects[MAX_RECTS];
    int count = 0, area = 0;
    for (int row = 0; row < BANDS;) {
        uint64_t bits = damage[row];
        int first = row++;
        if (!bits) continue;
        while (row < BANDS && damage[row]) bits |= damage[row++];
        for (int col = 0; bits; ) {
            if (count == MAX_RECTS || bits >> 54) return transfer(pixels,NULL);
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
    if (header[0] == 0x31504651) {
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

uint32_t pp_write(const uint32_t *p, size_t n) {
    return fwrite(p, 4, n, stdout) == n && fflush(stdout) == 0;
}

uint32_t pp_read(uint32_t *p, size_t n) { return fread(p,4,n,stdin) == n; }
uint32_t pp_eof(void) { return fgetc(stdin) == EOF && !ferror(stdin); }
uint64_t pp_now(void) { return SDL_GetTicksNS(); }

static int new_texture(void) {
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

uint32_t pp_present(const uint32_t *pixels, size_t n, const uint64_t *damage, size_t bands, uint64_t start, uint64_t tick, uint64_t hz) {
    uint64_t submitted = start ? SDL_GetTicksNS() : 0;
    uint64_t before = report ? SDL_GetTicksNS() : 0;
    if (n == WIDTH*HEIGHT && bands == BANDS && tick < 384 && upload(pixels,damage,tick)) {
        if (report) upload_ns += SDL_GetTicksNS() - before;
        uploaded = tick;
    } else {
        uploaded = UINT64_MAX;
        return 0;
    }
    if (SDL_RenderClear(renderer)
        && SDL_RenderTexture(renderer, texture, NULL, NULL)
        && (!start || overlay(tick, hz)) && SDL_RenderPresent(renderer)) {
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
