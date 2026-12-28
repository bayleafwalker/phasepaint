#include <SDL3/SDL.h>
#include <quickjs/quickjs.h>
#include <png.h>
#include <emmintrin.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum { W = 1720, H = 720, FPS = 12, PERIOD = 384 };
static uint8_t rgba[H][W][4];
// Each opaque patch usually contains the sprites painted above it. Keep
// disjoint patches separate and bound the number of GPU uploads.
static const SDL_Rect full = {0, 0, W, H};
static SDL_Rect damage[8];
static int changed;
static bool profiling;
static Uint64 palette_ns, copy_ns, blend_ns;

static void invalidate(void) {
    damage[0] = full;
    changed = 1;
}

static void mark(SDL_Rect rect) {
    SDL_Rect r;
    if (!SDL_GetRectIntersection(&rect, &full, &r)) return;
    for (int i = 0; i < changed; ++i) {
        SDL_Rect d = damage[i];
        if (d.x <= r.x && d.y <= r.y && d.x+d.w >= r.x+r.w && d.y+d.h >= r.y+r.h)
            return;
    }
    if (changed == (int)SDL_arraysize(damage)) invalidate();
    else damage[changed++] = r;
}

static JSContext *js;
static JSValue global;
static SDL_Window *window;

extern void cycle(uint32_t *, size_t, const uint32_t *, size_t, const uint32_t *, size_t,
                  const uint32_t *, size_t, uint32_t);

static void die(const char *error) {
    fprintf(stderr, "phasepaint: %s\n", error);
    exit(EXIT_FAILURE);
}

static JSValue checked(JSValue result) {
    if (JS_IsException(result)) {
        JSValue e = JS_GetException(js), stack = JS_GetPropertyStr(js, e, "stack");
        fprintf(stderr, "%s\n%s\n", JS_ToCString(js, e), JS_ToCString(js, stack));
        exit(EXIT_FAILURE);
    }
    return result;
}

static JSValue read_plate(JSContext *ctx, JSValueConst self, int argc, JSValueConst *args) {
    char path[512];
    const char *name = JS_ToCString(ctx, args[0]);
    if (!name || strspn(name, "abcdefghijklmnopqrstuvwxyz0123456789-") != strlen(name) ||
        snprintf(path, sizeof(path), ART_DIR "%s.png", name) >= (int)sizeof(path))
        die("Invalid scene id");
    JS_FreeCString(ctx, name);
    png_image image = {.version = PNG_IMAGE_VERSION};
    if (!png_image_begin_read_from_file(&image, path)) die(image.message);
    if (image.width != W || image.height != H) die("Unexpected plate dimensions");
    image.format = PNG_FORMAT_RGBA;
    if (!png_image_finish_read(&image, NULL, rgba, 0, NULL)) die(image.message);
    png_image_free(&image);
    invalidate();
    return JS_UNDEFINED;
}

static JSValue run_cycle(JSContext *ctx, JSValueConst self, int argc, JSValueConst *args) {
    uint32_t *p[4], step;
    size_t n[4];
    if (JS_ToUint32(ctx, &step, args[4]) || step >= 16) die("Invalid palette step");
    for (int i = 0; i < 4; ++i) {
        size_t bytes;
        uint8_t *data = JS_GetArrayBuffer(ctx, &bytes, args[i]);
        if (!data || !bytes || bytes % 4 || (uintptr_t)data % _Alignof(uint32_t))
            die("Invalid word buffer");
        p[i] = (uint32_t *)data;
        n[i] = bytes / 4;
        for (int j = 0; j < i; ++j) if (p[i] == p[j]) die("Aliased word buffers");
    }
    if (n[1] != n[2] || n[3] % 16) die("Invalid palette shape");
    // All buffers are distinct whole QuickJS allocations retained by the
    // arguments. No JS or GC runs during this synchronous Rust call.
    Uint64 start = profiling ? SDL_GetTicksNS() : 0;
    cycle(p[0], n[0], p[1], n[1], p[2], n[2], p[3], n[3], step);
    if (profiling) palette_ns += SDL_GetTicksNS() - start;
    return JS_UNDEFINED;
}

static SDL_Rect area(JSValueConst *args) {
    SDL_Rect r;
    if (JS_ToInt32(js, &r.x, args[0]) || JS_ToInt32(js, &r.y, args[1]) ||
        JS_ToInt32(js, &r.w, args[2]) || JS_ToInt32(js, &r.h, args[3]) ||
        r.x < -65536 || r.x > 65536 || r.y < -65536 || r.y > 65536 ||
        r.w <= 0 || r.w > 65536 || r.h <= 0 || r.h > 65536) die("Invalid image rectangle");
    return r;
}

// SSE2 is baseline on the flake's x86_64 target. For every possible
// numerator n in [0, 65025], ((n + 128) * 257) >> 16 == (n + 127) / 255.
static inline __m128i rounded255(__m128i n) {
    return _mm_mulhi_epu16(_mm_add_epi16(n, _mm_set1_epi16(128)), _mm_set1_epi16(257));
}

// Two pixels at a time, unpacked as 16-bit lanes. Replicate each pixel's
// own alpha across its four channels. Both sums fit in unsigned 16 bits.
static inline __m128i over(__m128i src, __m128i dst, __m128i opacity) {
    __m128i alpha = _mm_shufflehi_epi16(_mm_shufflelo_epi16(src, 255), 255);
    __m128i a = rounded255(_mm_mullo_epi16(alpha, opacity));
    __m128i inverse = _mm_sub_epi16(_mm_set1_epi16(255), a);
    return rounded255(_mm_add_epi16(_mm_mullo_epi16(src, a), _mm_mullo_epi16(dst, inverse)));
}

static void blend_row(uint8_t *dst, const uint8_t *src, int count, unsigned opacity) {
    __m128i zero = _mm_setzero_si128(), scale = _mm_set1_epi16(opacity);
    for (; count >= 4; count -= 4, src += 16, dst += 16) {
        __m128i s = _mm_loadu_si128((const __m128i *)src);
        __m128i d = _mm_loadu_si128((const __m128i *)dst);
        __m128i lo = over(_mm_unpacklo_epi8(s, zero), _mm_unpacklo_epi8(d, zero), scale);
        __m128i hi = over(_mm_unpackhi_epi8(s, zero), _mm_unpackhi_epi8(d, zero), scale);
        __m128i result = _mm_or_si128(_mm_packus_epi16(lo, hi), _mm_set1_epi32(-16777216));
        _mm_storeu_si128((__m128i *)dst, result);
    }
    for (; count; --count, src += 4, dst += 4) {
        unsigned a = (src[3] * opacity + 127) / 255;
        for (int c = 0; c < 3; ++c)
            dst[c] = (src[c] * a + dst[c] * (255 - a) + 127) / 255;
        dst[3] = 255;
    }
}

// -2 and -1 denote readback and replacement. Non-negative values blend a
// straight-alpha sprite over an opaque plate, including off-screen clipping.
static JSValue transfer(JSContext *ctx, JSValueConst self, int argc, JSValueConst *args) {
    SDL_Rect r = area(args + 1);
    int op;
    if (JS_ToInt32(ctx, &op, args[5]) || op < -2 || op > 255) die("Invalid transfer");
    size_t n;
    uint8_t *buf = JS_GetArrayBuffer(ctx, &n, args[0]);
    if (!buf || n != (size_t)r.w * r.h * 4) die("Image size mismatch");
    int left = SDL_max(0, r.x), right = SDL_min(W, r.x + r.w);
    if (left >= right) return JS_UNDEFINED;
    Uint64 start = profiling ? SDL_GetTicksNS() : 0;
    if (op != -2) mark(r);
    for (int y = SDL_max(0, r.y); y < SDL_min(H, r.y + r.h); ++y) {
        uint8_t *dst = rgba[y][left];
        uint8_t *src = buf + (((size_t)(y - r.y) * r.w) + (left - r.x)) * 4;
        if (op == -2) memcpy(src, dst, (right - left) * 4);
        else if (op == -1) memcpy(dst, src, (right - left) * 4);
        else if (op) blend_row(dst, src, right - left, op);
    }
    if (profiling) {
        Uint64 duration = SDL_GetTicksNS() - start;
        if (op < 0) copy_ns += duration;
        else blend_ns += duration;
    }
    return JS_UNDEFINED;
}

static JSValue fill(JSContext *ctx, JSValueConst self, int argc, JSValueConst *args) {
    SDL_Rect r = area(args);
    uint32_t color;
    if (JS_ToUint32(ctx, &color, args[4])) die("Invalid colour");
    mark(r);
    uint8_t pixel[4] = {color >> 16, color >> 8, color, 255};
    for (int y = SDL_max(0, r.y); y < SDL_min(H, r.y + r.h); ++y)
        for (int x = SDL_max(0, r.x); x < SDL_min(W, r.x + r.w); ++x)
            memcpy(rgba[y][x], pixel, 4);
    return JS_UNDEFINED;
}

static void script(const char *file) {
    size_t size;
    char *source = SDL_LoadFile(file, &size);
    if (!source) die(SDL_GetError());
    JS_FreeValue(js, checked(JS_Eval(js, source, size, file, JS_EVAL_TYPE_GLOBAL)));
    SDL_free(source);
}

static JSValue call(const char *name, int argc, JSValue *args) {
    JSValue fn = JS_GetPropertyStr(js, global, name);
    JSValue result = checked(JS_Call(js, fn, JS_UNDEFINED, argc, args));
    JS_FreeValue(js, fn);
    return result;
}

static void select_scene(const char *id, int delta) {
    JSValue args[] = {id ? JS_NewString(js, id) : JS_NULL, JS_NewInt32(js, delta)};
    JSValue title = call("selectScene", 2, args);
    if (window) {
        const char *s = JS_ToCString(js, title);
        SDL_SetWindowTitle(window, s);
        JS_FreeCString(js, s);
    }
    JS_FreeValue(js, title);
    JS_FreeValue(js, args[0]);
}

static void draw(int tick) {
    JSValue t = JS_NewInt32(js, tick);
    JS_FreeValue(js, call("frame", 1, &t));
}

static void check(void) {
    // Every integer numerator is checked using the actual vector operation.
    for (unsigned n = 0; n <= 65025; ++n) {
        unsigned actual = _mm_extract_epi16(rounded255(_mm_set1_epi16((short)n)), 0);
        if (actual != (n + 127) / 255) die("Incorrect vector division");
    }
    JS_FreeValue(js, call("checkHost", 0, NULL));
    JSValue length = call("sceneCount", 0, NULL);
    int count;
    if (JS_ToInt32(js, &count, length) || count < 1) die("Empty catalogue");
    JS_FreeValue(js, length);
    void *first = malloc(sizeof(rgba));
    if (!first) die("No frame memory");
    for (int i = 0; i < count; ++i) {
        select_scene(NULL, i != 0);
        draw(0);
        memcpy(first, rgba, sizeof(rgba));
        draw(PERIOD / 3);
        if (!memcmp(first, rgba, sizeof(rgba))) die("Static scene");
        draw(PERIOD - 1);
        draw(0);
        if (memcmp(first, rgba, sizeof(rgba))) die("Frame zero changed after replay");
    }
    free(first);
    printf("%d scenes passed the native replay check\n", count);
}

// Consume one reference frame at a time. Never store a loop on disk.
static void compare_loop(const char *id) {
    Uint64 start = SDL_GetTicksNS(), elapsed = 0, peak = 0;
    select_scene(id, 0);
    Uint64 setup = SDL_GetTicksNS() - start;
    profiling = true;
    uint8_t *expected = malloc(sizeof(rgba)), *texture = calloc(1, sizeof(rgba));
    if (!expected || !texture) die("No comparison memory");
    for (int tick = 0; tick < PERIOD; ++tick) {
        if (fread(expected, sizeof(rgba), 1, stdin) != 1) die("Missing reference frame");
        start = SDL_GetTicksNS();
        draw(tick);
        Uint64 duration = SDL_GetTicksNS() - start;
        elapsed += duration;
        peak = SDL_max(peak, duration);
        // Independently simulate texture writes to catch missed invalidations.
        for (int i = 0; i < changed; ++i) {
            SDL_Rect r = damage[i];
            for (int y = r.y; y < r.y + r.h; ++y)
                memcpy(texture + 4*(y*W+r.x), rgba[y][r.x], r.w * 4);
        }
        changed = 0;
        if (memcmp(texture, rgba, sizeof(rgba))) die("Missed texture update");
        if (memcmp(expected, rgba, sizeof(rgba))) {
            const uint8_t *pixel = (const uint8_t *)rgba;
            size_t i = 0;
            while (i < sizeof(rgba) && expected[i] == pixel[i]) ++i;
            fprintf(stderr, "%s tick %d mismatch at (%zu,%zu), channel %zu, got %u expected %u\n",
                    id, tick, (i / 4) % W, i / (4 * W), i % 4, pixel[i], expected[i]);
            exit(EXIT_FAILURE);
        }
    }
    if (fgetc(stdin) != EOF || ferror(stdin)) die("Invalid reference stream");
    free(expected);
    free(texture);
    printf("%s: %d frames matched, load %.1f ms, draw mean %.3f ms, max %.3f ms\n",
           id, PERIOD, setup / 1e6, elapsed / (PERIOD * 1e6), peak / 1e6);
    printf("  per frame (ms) palette %.3f, copy %.3f, blend %.3f, other %.3f\n",
           palette_ns / (PERIOD * 1e6), copy_ns / (PERIOD * 1e6), blend_ns / (PERIOD * 1e6),
           (elapsed - palette_ns - copy_ns - blend_ns) / (PERIOD * 1e6));
}

static SDL_Texture *texture_for(SDL_Renderer *renderer) {
    SDL_Texture *texture = SDL_CreateTexture(renderer, SDL_PIXELFORMAT_RGBA32,
                                              SDL_TEXTUREACCESS_STREAMING, W, H);
    if (!texture || !SDL_SetTextureScaleMode(texture, SDL_SCALEMODE_NEAREST) ||
        !SDL_SetTextureBlendMode(texture, SDL_BLENDMODE_NONE)) die(SDL_GetError());
    invalidate();
    return texture;
}

static void play(const char *id, int limit) {
    if (!SDL_SetHint(SDL_HINT_VIDEO_DRIVER, "wayland") || !SDL_Init(SDL_INIT_VIDEO))
        die(SDL_GetError());
    window = SDL_CreateWindow("Phasepaint", 1290, 540,
                              SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY);
    if (!window) die(SDL_GetError());
    SDL_Renderer *renderer = SDL_CreateRenderer(window, NULL);
    if (!renderer || !SDL_SetRenderLogicalPresentation(renderer, W, H,
                          SDL_LOGICAL_PRESENTATION_LETTERBOX)) die(SDL_GetError());
    SDL_Texture *texture = texture_for(renderer);
    fprintf(stderr, "Video %s, renderer %s\n", SDL_GetCurrentVideoDriver(),
            SDL_GetRendererName(renderer));
    select_scene(id, 0);
    int tick = 0, presented = 0;
    bool paused = false, dirty = true, redraw = true, done = false;
    Uint64 due = SDL_GetTicksNS();
    const Uint64 interval = SDL_NS_PER_SECOND / FPS;
    while (!done) {
        SDL_WindowFlags flags = SDL_GetWindowFlags(window);
        bool visible = !(flags & (SDL_WINDOW_HIDDEN | SDL_WINDOW_MINIMIZED | SDL_WINDOW_OCCLUDED));
        bool playing = visible && !paused;
        Uint64 now = SDL_GetTicksNS();
        if (playing && !dirty && now >= due) {
            tick = (tick + 1) % PERIOD;
            dirty = true;
        }
        if (visible && (dirty || redraw)) {
            if (dirty) {
                draw(tick);
                for (int i = 0; i < changed; ++i) {
                    SDL_Rect r = damage[i];
                    if (!SDL_UpdateTexture(texture, &r, rgba[r.y][r.x], W * 4)) die(SDL_GetError());
                }
                redraw |= changed > 0;
                changed = 0;
                due = now + interval;
            }
            if (redraw && (!SDL_RenderClear(renderer) ||
                           !SDL_RenderTexture(renderer, texture, NULL, NULL) ||
                           !SDL_RenderPresent(renderer))) die(SDL_GetError());
            if (dirty && limit && ++presented == limit) break;
            dirty = redraw = false;
        }
        // Block indefinitely while paused or obscured. Never queue catch-up frames.
        SDL_Event e;
        now = SDL_GetTicksNS();
        if (!playing) {
            if (!SDL_WaitEvent(&e)) die(SDL_GetError());
        } else {
            int delay = now >= due ? 0 : (int)((due - now + 999999) / 1000000);
            if (!SDL_WaitEventTimeout(&e, delay)) continue;
        }
        do {
            switch (e.type) {
            case SDL_EVENT_QUIT: case SDL_EVENT_WINDOW_CLOSE_REQUESTED:
                done = true;
                break;
            case SDL_EVENT_WINDOW_EXPOSED: case SDL_EVENT_WINDOW_SHOWN:
            case SDL_EVENT_WINDOW_RESTORED: case SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED:
                redraw = true;
                break;
            case SDL_EVENT_RENDER_DEVICE_RESET: case SDL_EVENT_RENDER_TARGETS_RESET:
                SDL_DestroyTexture(texture);
                texture = texture_for(renderer);
                dirty = true;
                break;
            case SDL_EVENT_RENDER_DEVICE_LOST:
                die("Renderer lost. Restart the player.");
                break;
            case SDL_EVENT_KEY_DOWN:
                if (e.key.repeat) break;
                switch (e.key.key) {
                case SDLK_ESCAPE: case SDLK_Q: done = true; break;
                case SDLK_SPACE: paused = !paused; break;
                case SDLK_F11: case SDLK_F:
                    SDL_SetWindowFullscreen(window, !(SDL_GetWindowFlags(window) & SDL_WINDOW_FULLSCREEN));
                    break;
                case SDLK_LEFT: case SDLK_RIGHT:
                    select_scene(NULL, e.key.key == SDLK_RIGHT ? 1 : -1);
                    dirty = true;
                    break;
                }
            }
        } while (SDL_PollEvent(&e));
    }
    SDL_DestroyTexture(texture);
    SDL_DestroyRenderer(renderer);
    SDL_DestroyWindow(window);
    SDL_Quit();
}

static int number(const char *s, int min, int max) {
    char *end;
    long v = strtol(s, &end, 10);
    if (s == end || *end || v < min || v > max) die("Argument out of range");
    return (int)v;
}

int main(int argc, char **argv) {
    JSRuntime *runtime = JS_NewRuntime();
    if (!runtime) die("No QuickJS runtime");
    js = JS_NewContext(runtime);
    if (!js) die("No QuickJS context");
    global = JS_GetGlobalObject(js);
    JS_SetPropertyStr(js, global, "readPlate", JS_NewCFunction(js, read_plate, "readPlate", 1));
    JS_SetPropertyStr(js, global, "transfer", JS_NewCFunction(js, transfer, "transfer", 6));
    JS_SetPropertyStr(js, global, "fill", JS_NewCFunction(js, fill, "fill", 5));
    JS_SetPropertyStr(js, global, "cycle", JS_NewCFunction(js, run_cycle, "cycle", 5));
    script(ART_DIR "scenes.js");
    script(ART_DIR "wasm.js");
    script(ART_DIR "palette.js");
    script(ART_DIR "scene.js");
    script(ART_DIR "host.js");
    if (argc == 2 && !strcmp(argv[1], "--check")) check();
    else if (argc == 3 && !strcmp(argv[1], "--bench")) {
        Uint64 start = SDL_GetTicksNS(), times[PERIOD];
        select_scene(argv[2], 0);
        Uint64 load = SDL_GetTicksNS() - start;
        for (int i = 0; i < 16; ++i) { draw(i); changed = 0; }
        for (int i = 0; i < PERIOD; ++i) {
            start = SDL_GetTicksNS();
            draw(i);
            times[i] = SDL_GetTicksNS() - start;
            changed = 0;
        }
        fprintf(stderr, "load %llu\n", (unsigned long long)load);
        for (int i = 0; i < PERIOD; ++i)
            fprintf(stderr, "draw %llu\n", (unsigned long long)times[i]);
    }
    else if (argc == 3 && !strcmp(argv[1], "--compare")) compare_loop(argv[2]);
    else if (argc == 4 && !strcmp(argv[1], "--dump")) {
        int tick = number(argv[3], 0, PERIOD - 1);
        select_scene(argv[2], 0);
        draw(tick);
        if (fwrite(rgba, sizeof(rgba), 1, stdout) != 1 || fflush(stdout)) die("Output failed");
    } else if (argc == 3 && !strcmp(argv[1], "--frames")) play(NULL, number(argv[2], 1, 1000000));
    else if (argc == 1 || (argc == 2 && argv[1][0] != '-')) play(argv[1], 0);
    else {
        puts("phasepaint [scene] | --frames N | --check | --bench SCENE | --compare SCENE | --dump SCENE TICK\n"
             "Left/Right switch, Space pauses, F11 toggles fullscreen, Esc exits.");
        if (argc != 2 || strcmp(argv[1], "--help")) return EXIT_FAILURE;
    }
    JS_FreeValue(js, global);
    JS_FreeContext(js);
    JS_FreeRuntime(runtime);
    return EXIT_SUCCESS;
}
