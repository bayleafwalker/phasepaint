// One process draws one output. Without an output name, a small parent that
// never opens SDL or a GPU context starts a child per output and follows
// hotplug. Every child reads UTC, so outputs agree without talking.
#include "wallpaper.h"
#include <errno.h>
#include <poll.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/signalfd.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#include <wayland-client.h>
#include "wlr-layer-shell-unstable-v1-client-protocol.h"

enum { OUTPUTS = 16, NAME = 128 };
typedef struct {
    struct wl_output *output;
    uint32_t id;
    pid_t child;
    char name[NAME];
    bool described;
} Output;

bool wall_on;
static char wanted[NAME];
static Output outputs[OUTPUTS];
static struct zwlr_layer_shell_v1 *shell;
static struct wl_compositor *compositor;
static struct wl_registry *registry;

static void geometry(void *d, struct wl_output *o, int32_t x, int32_t y, int32_t w, int32_t h,
                     int32_t s, const char *make, const char *model, int32_t t) {}
static void mode(void *d, struct wl_output *o, uint32_t f, int32_t w, int32_t h, int32_t r) {}
static void scale(void *d, struct wl_output *o, int32_t s) {}
static void description(void *d, struct wl_output *o, const char *s) {}
static void done(void *d, struct wl_output *o) { ((Output *)d)->described = true; }
static void name(void *d, struct wl_output *o, const char *s) {
    snprintf(((Output *)d)->name, NAME, "%s", s);
}
static const struct wl_output_listener output_events = {
    .geometry = geometry, .mode = mode, .done = done, .scale = scale,
    .name = name, .description = description};

static void added(void *d, struct wl_registry *r, uint32_t id, const char *type, uint32_t version) {
    if (!strcmp(type, zwlr_layer_shell_v1_interface.name))
        shell = wl_registry_bind(r, id, &zwlr_layer_shell_v1_interface, 1);
    else if (!strcmp(type, wl_compositor_interface.name))
        compositor = wl_registry_bind(r, id, &wl_compositor_interface, 1);
    else if (!strcmp(type, wl_output_interface.name) && version >= 4) // v4 carries names
        for (int i = 0; i < OUTPUTS; i++) if (!outputs[i].output) {
            outputs[i] = (Output){.id = id, .output = wl_registry_bind(r, id, &wl_output_interface, 4)};
            wl_output_add_listener(outputs[i].output, &output_events, &outputs[i]);
            break;
        }
}

static void removed(void *d, struct wl_registry *r, uint32_t id) {
    for (int i = 0; i < OUTPUTS; i++) if (outputs[i].output && outputs[i].id == id) {
        if (outputs[i].child > 0) kill(outputs[i].child, SIGTERM);
        wl_output_release(outputs[i].output);
        outputs[i] = (Output){0};
    }
}
static const struct wl_registry_listener registry_events = {added, removed};

static bool discover(struct wl_display *display) {
    registry = wl_display_get_registry(display);
    wl_registry_add_listener(registry, &registry_events, NULL);
    // Globals arrive in the first trip and output names in the second.
    if (wl_display_roundtrip(display) < 0 || wl_display_roundtrip(display) < 0) return false;
    if (shell && compositor) return true;
    fprintf(stderr, "This compositor has no wlr-layer-shell, which a wallpaper needs.\n");
    return false;
}

// 1 continues as the player for one output, 0 is failure.
static uint32_t supervise(void) {
    struct wl_display *display = wl_display_connect(NULL);
    if (!display) { fprintf(stderr, "No Wayland display.\n"); return 0; }
    if (!discover(display)) return 0;
    sigset_t set, old;
    sigemptyset(&set);
    sigaddset(&set, SIGCHLD);
    sigprocmask(SIG_BLOCK, &set, &old);
    int child = signalfd(-1, &set, SFD_CLOEXEC | SFD_NONBLOCK);
    if (child < 0) return 0;
    pid_t parent = getpid();
    while (true) {
        for (int i = 0; i < OUTPUTS; i++) {
            Output *o = &outputs[i];
            if (!o->described || !*o->name || o->child) continue;
            o->child = fork();
            if (o->child < 0) return 0;
            if (o->child) continue;
            prctl(PR_SET_PDEATHSIG, SIGTERM);
            if (getppid() != parent) _exit(0);
            sigprocmask(SIG_SETMASK, &old, NULL);
            memcpy(wanted, o->name, NAME);
            close(child);
            close(wl_display_get_fd(display)); // The parent still owns this connection.
            memset(outputs, 0, sizeof(outputs));
            shell = NULL;
            compositor = NULL;
            return 1;
        }
        if (wl_display_dispatch_pending(display) < 0) return 0;
        wl_display_flush(display);
        struct pollfd fds[] = {{wl_display_get_fd(display), POLLIN, 0}, {child, POLLIN, 0}};
        if (poll(fds, 2, -1) < 0 && errno != EINTR) return 0;
        if (fds[0].revents && wl_display_dispatch(display) < 0) return 0;
        struct signalfd_siginfo info;
        while (read(child, &info, sizeof(info)) > 0) {}
        int status;
        for (pid_t pid; (pid = waitpid(-1, &status, WNOHANG)) > 0;) {
            // A clean exit means the output went away. Anything else is a
            // failure that a service manager should see and restart.
            if (!WIFEXITED(status) || WEXITSTATUS(status)) return 0;
            for (int i = 0; i < OUTPUTS; i++) if (outputs[i].child == pid) outputs[i].child = -1;
        }
    }
}

uint32_t pp_wall(const uint8_t *output, size_t n) {
    if (n >= NAME) return 0;
    memcpy(wanted, output, n);
    if (!n && !supervise()) return 0;
    return wall_on = true;
}

uint32_t pp_walled(void) { return wall_on; }

static SDL_Window *window;
static struct wl_surface *surface;
static struct zwlr_layer_surface_v1 *layer;
static struct wl_callback *frame;
static bool configured, closed;
static SDL_AtomicInt covered;
static void watch_cover(void);

static void configure(void *d, struct zwlr_layer_surface_v1 *l, uint32_t serial, uint32_t w, uint32_t h) {
    zwlr_layer_surface_v1_ack_configure(l, serial);
    if (w && h) SDL_SetWindowSize(window, w, h);
    configured = true;
}
static void quit(void *d, struct zwlr_layer_surface_v1 *l) {
    SDL_Event e = {.type = SDL_EVENT_QUIT};
    closed = true;
    SDL_PushEvent(&e);
}
static const struct zwlr_layer_surface_v1_listener layer_events = {configure, quit};

static void wanted_frame(void *d, struct wl_callback *c, uint32_t ms) {
    SDL_Event e = {.type = SDL_EVENT_USER}; // Ends the wait in pp_wait.
    wl_callback_destroy(c);
    frame = NULL;
    SDL_PushEvent(&e);
}
static const struct wl_callback_listener frame_events = {wanted_frame};

SDL_Window *wall_window(void) {
    SDL_PropertiesID p = SDL_CreateProperties();
    SDL_SetStringProperty(p, SDL_PROP_WINDOW_CREATE_TITLE_STRING, "Phasepaint wallpaper");
    SDL_SetNumberProperty(p, SDL_PROP_WINDOW_CREATE_WIDTH_NUMBER, 1290);
    SDL_SetNumberProperty(p, SDL_PROP_WINDOW_CREATE_HEIGHT_NUMBER, 540);
    SDL_SetBooleanProperty(p, SDL_PROP_WINDOW_CREATE_RESIZABLE_BOOLEAN, true);
    SDL_SetBooleanProperty(p, SDL_PROP_WINDOW_CREATE_HIGH_PIXEL_DENSITY_BOOLEAN, true);
    SDL_SetBooleanProperty(p, SDL_PROP_WINDOW_CREATE_WAYLAND_SURFACE_ROLE_CUSTOM_BOOLEAN, true);
    window = SDL_CreateWindowWithProperties(p);
    SDL_DestroyProperties(p);
    return window;
}

bool wall_attach(void) {
    SDL_PropertiesID p = SDL_GetWindowProperties(window);
    struct wl_display *display = SDL_GetPointerProperty(p, SDL_PROP_WINDOW_WAYLAND_DISPLAY_POINTER, NULL);
    surface = SDL_GetPointerProperty(p, SDL_PROP_WINDOW_WAYLAND_SURFACE_POINTER, NULL);
    if (!display || !surface || !discover(display)) return false;
    struct wl_output *output = NULL;
    for (int i = 0; i < OUTPUTS; i++)
        if (outputs[i].output && !strcmp(outputs[i].name, wanted)) output = outputs[i].output;
    if (!output) { fprintf(stderr, "No output named %s.\n", wanted); return false; }
    // The bottom layer is above hyprpaper, swaybg and friends and below every
    // window, so a still wallpaper can stay underneath as a fallback.
    layer = zwlr_layer_shell_v1_get_layer_surface(shell, surface, output,
        ZWLR_LAYER_SHELL_V1_LAYER_BOTTOM, "phasepaint");
    zwlr_layer_surface_v1_add_listener(layer, &layer_events, NULL);
    zwlr_layer_surface_v1_set_anchor(layer, 15);
    zwlr_layer_surface_v1_set_exclusive_zone(layer, -1); // Run underneath panels.
    // Pointer motion over the desktop must not wake the player.
    struct wl_region *none = wl_compositor_create_region(compositor);
    wl_surface_set_input_region(surface, none);
    wl_region_destroy(none);
    wl_surface_commit(surface);
    while (!configured && !closed) if (wl_display_roundtrip(display) < 0) return false;
    if (configured) watch_cover();
    return configured;
}

void wall_frame(void) {
    if (frame) return;
    frame = wl_surface_frame(surface);
    wl_callback_add_listener(frame, &frame_events, NULL);
}
bool wall_ready(void) { return !frame && !SDL_GetAtomicInt(&covered); }

// Hyprland asks for frames even behind a fullscreen window, so ask it which
// outputs are covered. Other compositors are left to withhold the frame.
static int hyprland(const char *socket_name) {
    const char *run = getenv("XDG_RUNTIME_DIR"), *id = getenv("HYPRLAND_INSTANCE_SIGNATURE");
    struct sockaddr_un a = {.sun_family = AF_UNIX};
    if (!run || !id || snprintf(a.sun_path, sizeof(a.sun_path), "%s/hypr/%s/%s",
                               run, id, socket_name) >= (int)sizeof(a.sun_path)) return -1;
    int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (fd >= 0 && connect(fd, (struct sockaddr *)&a, sizeof(a))) { close(fd); fd = -1; }
    return fd;
}

static FILE *ask(const char *request) {
    int fd = hyprland(".socket.sock");
    if (fd < 0) return NULL;
    if (write(fd, request, strlen(request)) < 0) { close(fd); return NULL; }
    return fdopen(fd, "r");
}

static bool hidden(void) {
    char line[1024], heading[NAME+16];
    int active = 0, space = 0, state;
    bool here = false, found = false;
    FILE *f = ask("/monitors");
    if (!f) return false;
    snprintf(heading, sizeof(heading), "Monitor %s (", wanted);
    while (fgets(line, sizeof(line), f)) {
        if (!strncmp(line, "Monitor ", 8)) here = !strncmp(line, heading, strlen(heading));
        if (here && sscanf(line, " active workspace: %d", &active) == 1) found = true;
    }
    fclose(f);
    if (!found || !(f = ask("/clients"))) return false;
    found = false;
    while (fgets(line, sizeof(line), f)) {
        if (!strncmp(line, "Window ", 7)) space = 0;
        else if (sscanf(line, " workspace: %d", &space) != 1 &&
            sscanf(line, " fullscreen: %d", &state) == 1 && (state & 2) && space == active) found = true;
    }
    fclose(f);
    return found;
}

static int follow(void *data) {
    static const char *const causes[] = {"fullscreen>>", "workspace>>", "focusedmon>>",
        "openwindow>>", "closewindow>>", "movewindow>>", "moveworkspace>>"};
    // No FILE here. Exit waits for every stream, and this one is always reading.
    int fd = (int)(intptr_t)data;
    char line[32], bytes[4096];
    size_t used = 0;
    bool look = true;
    for (ssize_t n = 0; n >= 0;) {
        if (look) {
            int now = hidden();
            if (SDL_SetAtomicInt(&covered, now) != now) {
                SDL_Event e = {.type = SDL_EVENT_USER};
                SDL_PushEvent(&e);
            }
            look = false;
        }
        n = read(fd, bytes, sizeof(bytes));
        if (!n || (n < 0 && errno != EINTR)) break;
        if (n < 0) n = 0;
        for (ssize_t i = 0; i < n; i++) {
            if (bytes[i] != '\n') { if (used < sizeof(line)-1) line[used++] = bytes[i]; continue; }
            line[used] = 0;
            used = 0;
            for (size_t c = 0; c < SDL_arraysize(causes); c++)
                if (!strncmp(line, causes[c], strlen(causes[c]))) look = true;
        }
    }
    // Without news from the compositor, keep painting.
    SDL_SetAtomicInt(&covered, 0);
    close(fd);
    return 0;
}

static void watch_cover(void) {
    int fd = hyprland(".socket2.sock");
    if (fd < 0) return;
    SDL_Thread *t = SDL_CreateThread(follow, "cover", (void *)(intptr_t)fd);
    if (t) SDL_DetachThread(t);
}

uint64_t wall_now(void) {
    struct timespec t;
    clock_gettime(CLOCK_REALTIME, &t);
    return t.tv_sec*UINT64_C(1000000000) + t.tv_nsec;
}

void wall_close(void) {
    if (frame) wl_callback_destroy(frame);
    if (layer) zwlr_layer_surface_v1_destroy(layer);
    frame = NULL;
    layer = NULL;
}
