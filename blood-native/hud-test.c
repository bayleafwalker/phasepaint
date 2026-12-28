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

int main(void) {
    assert(SDL_Init(SDL_INIT_EVENTS));
    SDL_Surface *surface = SDL_CreateSurface(1720, 720, SDL_PIXELFORMAT_RGBA32);
    assert(surface);
    renderer = SDL_CreateSoftwareRenderer(surface);
    assert(renderer && new_texture());
    assert(SDL_SetRenderLogicalPresentation(renderer, 1720, 720, SDL_LOGICAL_PRESENTATION_LETTERBOX));
    static uint32_t pixels[1720 * 720];
    const uint32_t *display = surface->pixels;

    // A half second at ten frames per second with no sleep in the test.
    sample(0, 1000000, 3000000);
    for (uint64_t t = 100000000; t <= 500000000; t += 100000000)
        sample(t, t+1000000, t+3000000);
    assert(!SDL_strcmp(stats.line, "10.0 FPS   Draw 1.00 ms   SDL 2.00 ms"));
    assert(pp_present(pixels, 1720*720, 0, 0, 12));
    uint32_t backdrop = display[20*1720+20];
    assert(pp_present(pixels, 1720*720, SDL_GetTicksNS(), 5, 0));
    assert(display[20*1720+20] != backdrop && !pixels[20*1720+20]);
    press(SDLK_F3, 8);
    assert(pp_present(pixels, 1720*720, 0, 5, 12));
    assert(display[20*1720+20] == backdrop);
    sample(1, 2, 3);
    press(SDLK_SPACE, 2);
    SDL_DestroyTexture(texture);
    SDL_DestroyRenderer(renderer);
    SDL_DestroySurface(surface);
    SDL_Quit();
    puts("HUD timing, toggle, pause and clean redraw passed");
}
