// Wallpaper mode: the player's window becomes a wlr-layer-shell surface.
#include <SDL3/SDL.h>
float pp_wall_scale(float w, float h, float art_w, float art_h); // Blood
#ifdef PP_NO_WALLPAPER // The SDL and pacing tests run without a compositor.
enum { wall_on = 0 };
static inline SDL_Window *wall_window(void) { return NULL; }
static inline bool wall_attach(void) { return false; }
static inline void wall_frame(void) {}
static inline bool wall_ready(void) { return true; }
static inline uint64_t wall_now(void) { return 0; }
static inline void wall_close(void) {}
uint32_t pp_wall(const uint8_t *output, size_t n) { return 0; }
uint32_t pp_walled(void) { return 0; }
uint32_t pp_wall_connect(void) { return 0; }
uint64_t pp_wall_output(uint32_t i) { return 0; }
uint32_t pp_wall_fork(uint32_t i) { return 0; }
void pp_wall_stop(uint32_t i) {}
uint32_t pp_wall_wait(void) { return 0; }
#ifdef PP_NO_BLOOD
float pp_wall_scale(float w, float h, float art_w, float art_h) { return 0; }
#endif
#else
extern bool wall_on;
SDL_Window *wall_window(void); // Create the window before its renderer,
bool wall_attach(void);        // then give it a place on the output.
void wall_frame(void);         // Ask when the compositor next wants a frame.
bool wall_ready(void);         // False until it does.
uint64_t wall_now(void);       // UTC in nanoseconds.
void wall_close(void);
#endif
