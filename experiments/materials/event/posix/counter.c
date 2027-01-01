// An isolated source of observations for the two-lane policy experiment.
// The kernel stores the ready lists. The application chooses a lane and
// owns the retry policy. Nothing here links to the simulator or player.
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <mqueue.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#define MS UINT64_C(1000000)
#define SEC (1000 * MS)
enum { WORKERS = 5, LETTERS = 18, CAPACITY = 10 };

struct letter { int id, attempt; };
struct event {
    uint64_t ns;
    const char *kind;
    int id, worker, attempt;
};
static struct event logbook[80];
static unsigned count;
static uint64_t epoch, retry_due;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t changed = PTHREAD_COND_INITIALIZER;
static mqd_t lanes[2];
static int next_lane, early, classified, opened, finished;

static void fail(const char *what) {
    perror(what);
    exit(EXIT_FAILURE);
}

static void checked(int code) {
    if (code) { errno = code; fail("worker"); }
}

static uint64_t now(void) {
    struct timespec t;
    if (clock_gettime(CLOCK_MONOTONIC, &t)) fail("clock_gettime");
    return (uint64_t)t.tv_sec * SEC + (uint64_t)t.tv_nsec;
}

static void until(uint64_t deadline) {
    struct timespec target = { .tv_sec = (time_t)(deadline / SEC), .tv_nsec = (long)(deadline % SEC) };
    int error;
    do error = clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &target, NULL);
    while (error == EINTR);
    checked(error);
}

// All decisions and log writes use the same lock. Never block in a
// kernel queue or wait for service while holding that lock.
static uint64_t record(const char *kind, struct letter item, int worker) {
    uint64_t at = now();
    if (count >= sizeof logbook / sizeof logbook[0]) abort();
    logbook[count++] = (struct event){at - epoch, kind, item.id, worker, item.attempt};
    return at;
}

static mqd_t private_lane(int i) {
    char name[64];
    snprintf(name, sizeof name, "/phasepaint-%ld-%d", (long)getpid(), i);
    struct mq_attr attr = {.mq_maxmsg = CAPACITY, .mq_msgsize = sizeof(struct letter)};
    mqd_t q = mq_open(name, O_CREAT | O_EXCL | O_RDWR | O_NONBLOCK, 0600, &attr);
    if (q == (mqd_t)-1) fail("mq_open");
    if (mq_unlink(name)) fail("mq_unlink");
    return q;
}

static void enqueue(struct letter item, unsigned priority) {
    if (mq_send(lanes[item.id < 0], (const char *)&item, sizeof item, priority))
        fail("mq_send");
    record(item.attempt ? "rejoin" : "arrive", item, 0);
}

static int claim(struct letter *item) {
    for (int i = 0; i < 2; i++) {
        int lane = (next_lane + i) % 2;
        ssize_t n = mq_receive(lanes[lane], (char *)item, sizeof *item, NULL);
        if (n == -1 && errno == EAGAIN) continue;
        if (n == -1) fail("mq_receive");
        if (n != (ssize_t)sizeof *item) { errno = EMSGSIZE; fail("short message"); }
        next_lane = 1 - lane;
        item->attempt++;
        return 1;
    }
    return 0;
}

static void classify(void) {
    classified = 1;
    record("classify", (struct letter){0}, 0);
}

static void *serve(void *arg) {
    int worker = *(int *)arg;
    checked(pthread_mutex_lock(&lock));
    while (finished < LETTERS) {
        struct letter item;
        if (!opened || !claim(&item)) {
            checked(pthread_cond_wait(&changed, &lock));
            continue;
        }
        uint64_t start = record("start", item, worker);
        checked(pthread_mutex_unlock(&lock));
        until(start + (item.id > 0 ? 50 : 100) * MS);
        checked(pthread_mutex_lock(&lock));
        if (item.id == 10 && !classified && early) classify();
        if (item.id == 10 && !classified) {
            retry_due = record("delay", item, worker) + 500 * MS;
            classify();
        } else {
            record(item.id == 10 ? "dead" : "ack", item, worker);
            finished++;
        }
        checked(pthread_cond_broadcast(&changed));
    }
    checked(pthread_mutex_unlock(&lock));
    return NULL;
}

int main(int argc, char **argv) {
    if ((argc != 2 && argc != 3) || (argc == 3 && strcmp(argv[2], "--hold")) ||
        (strcmp(argv[1], "early") && strcmp(argv[1], "late") && strcmp(argv[1], "priority"))) {
        fputs("Use counter early|late|priority [--hold]\n", stderr);
        return 2;
    }
    early = strcmp(argv[1], "late") != 0;
    int priority = strcmp(argv[1], "priority") == 0;
    pthread_t workers[WORKERS];
    int ids[WORKERS];
    lanes[0] = private_lane(0);
    lanes[1] = private_lane(1);
    checked(pthread_mutex_lock(&lock));
    for (int i = 0; i < WORKERS; i++) {
        ids[i] = i + 1;
        checked(pthread_create(&workers[i], NULL, serve, ids + i));
    }
    epoch = now();
    for (int i = 1; i <= 10; i++) enqueue((struct letter){i, 0}, 0);
    for (int i = 1; i <= 8; i++) enqueue((struct letter){-i, 0}, priority && i == 8);
    checked(pthread_mutex_unlock(&lock));
    if (argc == 3) until(epoch + 10 * SEC);
    checked(pthread_mutex_lock(&lock));
    record("open", (struct letter){0}, 0);
    opened = 1;
    checked(pthread_cond_broadcast(&changed));
    while (finished < LETTERS) {
        if (!retry_due) checked(pthread_cond_wait(&changed, &lock));
        else {
            uint64_t deadline = retry_due;
            retry_due = 0;
            checked(pthread_mutex_unlock(&lock));
            until(deadline);
            checked(pthread_mutex_lock(&lock));
            enqueue((struct letter){10, 1}, 0);
            checked(pthread_cond_broadcast(&changed));
        }
    }
    checked(pthread_mutex_unlock(&lock));
    for (int i = 0; i < WORKERS; i++) checked(pthread_join(workers[i], NULL));
    for (int i = 0; i < 2; i++) if (mq_close(lanes[i])) fail("mq_close");
    for (unsigned i = 0; i < count; i++) {
        struct event e = logbook[i];
        printf("%" PRIu64 "\t%s\t%d\t%d\t%d\n", e.ns, e.kind, e.id, e.worker, e.attempt);
    }
    return fflush(stdout) == EOF;
}
