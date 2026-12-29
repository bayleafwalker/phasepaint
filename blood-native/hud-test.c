// Standalone test of the SDL presentation layer, no window or pack required.
#include "platform.c"
#include <assert.h>

static void press(SDL_Keycode key, int expected) {
    SDL_Event e = {.type = SDL_EVENT_KEY_DOWN};
    e.key.key = key;
    assert(SDL_PushEvent(&e));
    assert(pp_wait(100) == (uint32_t)expected);
    assert(stats.since == 0 && !stats.line[0]);
}

int main(int argc, char **argv) {
    (void)argv;
    assert(SDL_Init(SDL_INIT_EVENTS));
    SDL_Surface *surface = SDL_CreateSurface(1720, 720, SDL_PIXELFORMAT_RGBA32);
    assert(surface);
    renderer = SDL_CreateSoftwareRenderer(surface);
    assert(renderer && new_texture());
    assert(SDL_SetRenderLogicalPresentation(renderer, 1720, 720, SDL_LOGICAL_PRESENTATION_LETTERBOX));
    static uint32_t pixels[1720 * 720];
    uint64_t damage[BANDS] = {0};
    const uint32_t *display = surface->pixels;

    // A half second at ten frames per second with no sleep in the test.
    sample(0, 1000000, 3000000);
    for (uint64_t t = 100000000; t <= 500000000; t += 100000000)
        sample(t, t+1000000, t+3000000);
    assert(!SDL_strcmp(stats.line, "10.0 FPS   Draw 1.00 ms   SDL 2.00 ms"));
    assert(pp_present(pixels, 1720*720, damage, BANDS, 0, 0, 12, 0));
    uint32_t backdrop = display[20*1720+20];
    assert(pp_present(pixels, 1720*720, damage, BANDS, SDL_GetTicksNS(), 5, 0, 4));
    assert(display[20*1720+20] != backdrop && !pixels[20*1720+20]);
    press(SDLK_F3, 8);
    assert(pp_present(pixels, 1720*720, damage, BANDS, 0, 5, 12, 4));
    assert(display[20*1720+20] == backdrop);
    // The overlay changed, but repeating a pose did not touch the texture.
    assert(upload_calls == 2);
    uint64_t before = upload_bytes;
    pixels[0] = 0xff76cfa0;
    pixels[WIDTH*HEIGHT-1] = 0xff340912;
    damage[0] = 1;
    damage[BANDS-1] = argc == 1 ? UINT64_C(1)<<53 : 0; // omit last tile on request
    assert(pp_present(pixels,WIDTH*HEIGHT,damage,BANDS,0,6,12, 5));
    assert(!SDL_memcmp(display,pixels,sizeof(pixels)));
    assert(upload_bytes-before == 4*24*(32+24));
    // No motion. An expose still repaints the cleared output surface.
    SDL_zeroa(damage);
    before = upload_bytes;
    assert(SDL_FillSurfaceRect(surface,NULL,0));
    assert(pp_present(pixels,WIDTH*HEIGHT,damage,BANDS,0,7,12, 6));
    assert(!SDL_memcmp(display,pixels,sizeof(pixels)) && before == upload_bytes);

    // Dense and fragmented sets take the single-transfer path.
    damage[0] = UINT64_C(0x15555555555555);
    pixels[20] = 0xff002244;
    assert(pp_present(pixels,WIDTH*HEIGHT,damage,BANDS,0,8,12, 7));
    assert(upload_bytes-before == sizeof(pixels));
    for (int i=0; i<BANDS; i++) damage[i]=(UINT64_C(1)<<54)-1;
    pixels[WIDTH*HEIGHT/2] = 0xff778899;
    assert(pp_present(pixels,WIDTH*HEIGHT,damage,BANDS,0,9,12, 8));
    assert(upload_bytes-before == 2*sizeof(pixels));
    assert(!SDL_memcmp(display,pixels,sizeof(pixels)));

    // A seek forces a full transfer. Wrap uses only the requested tiles.
    SDL_zeroa(damage);
    assert(pp_present(pixels,WIDTH*HEIGHT,damage,BANDS,0,383,12, 382));
    before = upload_bytes;
    damage[0] = 1;
    pixels[0] = 0xff00aaff;
    assert(pp_present(pixels,WIDTH*HEIGHT,damage,BANDS,0,384,12, 383));
    assert(upload_bytes-before == 4*24*32);
    assert(!SDL_memcmp(display,pixels,sizeof(pixels)));
    // LFB poses need not repeat after a legacy 384-sample turn.
    SDL_zeroa(damage);
    for (uint64_t t=768; t<=1153; t+=385) {
        before = upload_bytes;
        pixels[0] ^= 0x00808080;
        assert(pp_present(pixels,WIDTH*HEIGHT,damage,BANDS,0,t,12, t-1));
        assert(upload_bytes-before == sizeof(pixels));
        assert(!SDL_memcmp(display,pixels,sizeof(pixels)));
    }
    SDL_Event reset = {.type = SDL_EVENT_RENDER_DEVICE_RESET};
    assert(SDL_PushEvent(&reset));
    assert(pp_wait(100)==6);
    before = upload_bytes;
    assert(pp_present(pixels,WIDTH*HEIGHT,damage,BANDS,0,1153,12, 1152));
    assert(upload_bytes-before == sizeof(pixels));
    assert(!SDL_memcmp(display,pixels,sizeof(pixels)));
    sample(1, 2, 3);
    press(SDLK_SPACE, 2);
    SDL_DestroyTexture(texture);
    SDL_DestroyRenderer(renderer);
    SDL_DestroySurface(surface);
    SDL_Quit();
    puts("HUD, sparse upload, dense fallback, wrap, expose and texture reset passed");
}
