// Wallpaper mode: the player's window becomes a wlr-layer-shell surface.
#include <SDL3/SDL.h>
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
#else
extern bool wall_on;
SDL_Window *wall_window(void); // Create the window before its renderer,
bool wall_attach(void);        // then give it a place on the output.
void wall_frame(void);         // Ask when the compositor next wants a frame.
bool wall_ready(void);         // False until it does.
uint64_t wall_now(void);       // UTC in nanoseconds.
void wall_close(void);
#endif
