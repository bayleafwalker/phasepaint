// The bridge handles ABI-specific SDL events and byte I/O only. It never keeps
// Blood's slice pointers across a call. No scene instructions run here.
#include <SDL3/SDL.h>
#include <stdio.h>
#include <stdlib.h>
#include <zlib.h>

static SDL_Window *window;
static SDL_Renderer *renderer;
static SDL_Texture *texture;
static const char *names[] = {"demo"};
static const char *titles[] = {"The Passing Light"};

uint64_t pp_load(uint32_t scene, uint32_t *buffer, size_t capacity) {
    if (scene >= 1 || capacity > 0x1000000) return 0;
    char path[4096];
    const char *dir = getenv("PP_PACK_DIR");
    const char *base = dir ? dir : SDL_GetBasePath();
    if (!base || snprintf(path, sizeof(path), "%s/%s/%s.qfp.gz", base,
                         dir ? "." : "../share/phasepaint", names[scene]) >= (int)sizeof(path))
        return 0;
    gzFile input = gzopen(path, "rb");
    if (!input) { perror(path); return 0; }
    int bytes = gzread(input, buffer, (unsigned)(4 * capacity));
    // A positive gzread count and EOF can accompany a trailer CRC failure.
    int status;
    gzerror(input, &status);
    int ok = status == Z_OK && bytes > 0 && bytes % 4 == 0 && gzeof(input) && !gzdirect(input);
    if (gzclose(input) != Z_OK || !ok) return 0;
    if (window) SDL_SetWindowTitle(window, titles[scene]);
    return (uint64_t)bytes / 4;
}

uint32_t pp_write(const uint32_t *p, size_t n) {
    return fwrite(p, 4, n, stdout) == n && fflush(stdout) == 0;
}

uint32_t pp_read(uint32_t *p, size_t n) { return fread(p,4,n,stdin) == n; }
uint32_t pp_eof(void) { return fgetc(stdin) == EOF && !ferror(stdin); }
uint64_t pp_now(void) { return SDL_GetTicksNS(); }

static int new_texture(void) {
    texture = SDL_CreateTexture(renderer, SDL_PIXELFORMAT_RGBA32, SDL_TEXTUREACCESS_STREAMING, 1720, 720);
    return texture && SDL_SetTextureScaleMode(texture, SDL_SCALEMODE_NEAREST)
        && SDL_SetTextureBlendMode(texture, SDL_BLENDMODE_NONE);
}

uint32_t pp_open(void) {
    if (!SDL_SetHint(SDL_HINT_VIDEO_DRIVER, "wayland") || !SDL_Init(SDL_INIT_VIDEO)) goto error;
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
    SDL_DestroyTexture(texture);
    SDL_DestroyRenderer(renderer);
    SDL_DestroyWindow(window);
    SDL_Quit();
}

uint32_t pp_present(const uint32_t *pixels, size_t n) {
    if (n == 1720 * 720 && SDL_UpdateTexture(texture,NULL,pixels,1720*4)
        && SDL_RenderClear(renderer) && SDL_RenderTexture(renderer, texture, NULL, NULL)
        && SDL_RenderPresent(renderer)) return 1;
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
    case SDL_EVENT_WINDOW_RESTORED: case SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED: return 6;
    case SDL_EVENT_RENDER_DEVICE_RESET: case SDL_EVENT_RENDER_TARGETS_RESET:
        SDL_DestroyTexture(texture);
        return new_texture() ? 6 : 7;
    case SDL_EVENT_RENDER_DEVICE_LOST: return 7;
    case SDL_EVENT_KEY_DOWN:
        if (e.key.repeat) return 0;
        switch (e.key.key) {
        case SDLK_ESCAPE: case SDLK_Q: return 1;
        case SDLK_SPACE: return 2;
        case SDLK_LEFT: return 3;
        case SDLK_RIGHT: return 4;
        case SDLK_F11: case SDLK_F: return 5;
        }
    }
    return 0;
}
