// Standalone test of the SDL presentation layer, no window or pack required.
#define PP_NO_WALLPAPER
#define PP_NO_BLOOD
#include "platform.c"
#include <assert.h>

// These drive the original plate.
enum { WIDTH = 1720, HEIGHT = 720 };

static void press(SDL_Keycode key, int expected) {
    SDL_Event e = {.type = SDL_EVENT_KEY_DOWN};
    e.key.key = key;
    assert(SDL_PushEvent(&e));
    assert(pp_wait(100) == (uint32_t)expected);
    assert(stats.since == 0 && !stats.line[0]);
}

// Update the expected picture by walking pixels, independent of the upload
// planner. Vary all RGB channels within each tile so stride bugs are visible.
static uint64_t check_mask(const char *label, uint32_t *pixels, const uint32_t *display,
                           const uint64_t *mask, uint64_t tick, bool inject) {
    uint64_t damage[BANDS], changed = 0;
    SDL_memcpy(damage, mask, sizeof damage);
    for (unsigned y=0; y<HEIGHT; y++) for (unsigned x=0; x<WIDTH; x++) {
        if (!(mask[y/24] & (UINT64_C(1) << (x/32)))) continue;
        pixels[y*WIDTH+x] ^= ((x*911u + y*577u + (uint32_t)tick*17u) & 0x00ffffff) | 1;
        changed += 4;
    }
    if (inject) damage[BANDS-1] = 0;
    uint64_t bytes = upload_bytes, calls = upload_calls;
    assert(pp_present(pixels,WIDTH*HEIGHT,damage,BANDS,0,tick,144,tick-1));
    if (SDL_memcmp(display,pixels,4*WIDTH*HEIGHT)) {
        for (unsigned i=0; i<WIDTH*HEIGHT; i++) if (display[i] != pixels[i]) {
            fprintf(stderr,"%s mismatch at (%u,%u)\n",label,i%WIDTH,i/WIDTH);
            break;
        }
        abort();
    }
    bytes = upload_bytes-bytes;
    calls = upload_calls-calls;
    fprintf(stderr,"%s: %llu marked bytes, %llu transferred in %llu calls\n",
            label,(unsigned long long)changed,(unsigned long long)bytes,(unsigned long long)calls);
    assert(changed && bytes >= changed && bytes <= 4*WIDTH*HEIGHT);
    assert(calls && calls <= MAX_RECTS);
    return bytes;
}

static void adversarial(uint32_t *pixels, const uint32_t *display, bool inject) {
    const uint64_t full = 4*WIDTH*HEIGHT;
    uint64_t mask[BANDS];
    // Land precisely on the clipped right edge after a long diagonal.
    for (int row=0; row<BANDS; row++) mask[row]=UINT64_C(1) << (24+row);
    assert(check_mask("diagonal",pixels,display,mask,1154,inject)<full/4);
    // Repeated rows, split runs and a gap in the middle.
    for (int row=0; row<BANDS; row++) {
        int col=3*(row/3);
        mask[row]=row==15 ? 0 : (UINT64_C(3)<<col) | (UINT64_C(1)<<(53-col/2));
    }
    assert(check_mask("steps",pixels,display,mask,1155,false)<full/4);
    SDL_zeroa(mask);
    mask[0]=mask[1]=mask[15]=mask[BANDS-1]=UINT64_C(1)<<53;
    assert(check_mask("clipped column",pixels,display,mask,1156,false)==4*24*24*4);
    // Fragmented vertical islands. The planner may coalesce them or upload once.
    for (int row=0; row<BANDS; row++) mask[row]=row%2 ? 0 : UINT64_C(0x15555555555555);
    check_mask("fragmented",pixels,display,mask,1157,false);
    // Malformed high bits in the last band must not produce an out-of-bounds
    // rectangle or leave an unmarked pixel stale. Require a single full repair.
    for (int bit=54; bit<=63; bit+=9) {
        SDL_zeroa(mask);
        mask[0]=1;
        mask[BANDS-1]=(UINT64_C(1)<<bit) | (UINT64_C(1)<<53);
        pixels[WIDTH*HEIGHT/2] ^= 0x00ffff00;
        uint64_t calls=upload_calls;
        assert(check_mask("invalid column",pixels,display,mask,bit==54?1158:1159,false)==full);
        assert(upload_calls==calls+1);
    }
    // A caller supplying a malformed slice must not touch the texture. A
    // subsequent valid submission must repair even unmarked changes.
    SDL_zeroa(mask);
    uint64_t calls=upload_calls;
    assert(!pp_present(pixels,WIDTH*HEIGHT-1,mask,BANDS,0,1160,144,1159));
    assert(!pp_present(pixels,WIDTH*HEIGHT,mask,BANDS-1,0,1160,144,1159));
    assert(upload_calls==calls);
    pixels[0] ^= 0x00aabbcc;
    assert(pp_present(pixels,WIDTH*HEIGHT,mask,BANDS,0,1160,144,1159));
    assert(upload_calls==calls+1 && !SDL_memcmp(display,pixels,full));
    // Crossing tracks join, split, then exchange sides. Exercise every
    // column, including the final truncated tile, across adjacent frames.
    for (int step=0; step<4; step++) {
        for (int row=0; row<BANDS; row++) {
            int col=(row+step*8)%54;
            mask[row]=(UINT64_C(1)<<col) | (UINT64_C(1)<<(53-col));
        }
        check_mask("crossing",pixels,display,mask,1161+step,false);
    }
}

int main(int argc, char **argv) {
    bool inject_diagonal = argc == 2 && !strcmp(argv[1],"--inject-diagonal");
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
    damage[BANDS-1] = (argc == 1 || inject_diagonal) ? UINT64_C(1)<<53 : 0; // omit last tile on request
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
    adversarial(pixels,display,inject_diagonal);
    // Exercise the coarser driver cost model on the same pixel oracle.
    assert(pp_present(pixels,WIDTH*HEIGHT,damage,BANDS,0,1153,12,0));
    call_tiles = 48;
    adversarial(pixels,display,false);
    sample(1, 2, 3);
    press(SDLK_SPACE, 2);
    SDL_DestroyTexture(texture);
    SDL_DestroyRenderer(renderer);
    SDL_DestroySurface(surface);
    SDL_Quit();
    puts("HUD, stepped, clipped, fragmented and malformed damage, wrap, expose and texture reset passed");
}
