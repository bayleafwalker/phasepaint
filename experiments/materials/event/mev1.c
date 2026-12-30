/* Independent, bounded MEV1 wire reader for the queue experiment.
 * It deliberately knows nothing about the JavaScript scheduler or policy.
 * The semantic reader remains ledger.mjs; this program checks the bytes and
 * exposes a small summary suitable for a cross-language regression test. */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

#define HEADER 8u
#define RECORD 8u
#define MAX_EVENTS 20000u
#define MAX_TICK 1000000u
#define MAGIC 0x3156454du

static uint32_t u32(const unsigned char *p) {
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) |
           ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

static int16_t i16(const unsigned char *p) {
    uint16_t value = (uint16_t)p[0] | ((uint16_t)p[1] << 8);
    return (int16_t)value;
}

static int fail(const char *message) {
    fprintf(stderr, "MEV1: %s\n", message);
    return 2;
}

int main(int argc, char **argv) {
    if (argc != 2) return fail("usage: mev1 FILE");
    FILE *file = fopen(argv[1], "rb");
    if (!file) return fail("cannot open file");
    if (fseek(file, 0, SEEK_END) != 0) { fclose(file); return fail("cannot seek"); }
    long end = ftell(file);
    if (end < 0 || (unsigned long)end > HEADER + RECORD * MAX_EVENTS) {
        fclose(file); return fail("file is too large");
    }
    if (fseek(file, 0, SEEK_SET) != 0) { fclose(file); return fail("cannot rewind"); }
    size_t size = (size_t)end;
    unsigned char *bytes = (unsigned char *)malloc(size ? size : 1);
    if (!bytes) { fclose(file); return fail("out of memory"); }
    size_t got = fread(bytes, 1, size, file);
    fclose(file);
    if (got != size) { free(bytes); return fail("short read"); }
    if (size < HEADER || u32(bytes) != MAGIC) {
        free(bytes); return fail("bad magic or header");
    }
    uint32_t count = u32(bytes + 4);
    if (count < 1 || count > MAX_EVENTS || size != HEADER + RECORD * (size_t)count) {
        free(bytes); return fail("invalid event count or file length");
    }
    uint32_t previous = 0;
    unsigned int kinds[6] = {0, 0, 0, 0, 0, 0};
    int16_t first_id = 0, last_id = 0;
    for (uint32_t index = 0; index < count; index++) {
        const unsigned char *record = bytes + HEADER + RECORD * (size_t)index;
        uint32_t tick = u32(record);
        int16_t id = i16(record + 4);
        unsigned int kind = record[6] & 7u;
        unsigned int reason = record[6] >> 3;
        unsigned int worker = record[7] & 15u;
        unsigned int attempt = record[7] >> 4;
        if (tick > MAX_TICK || (index && tick < previous)) {
            free(bytes); return fail("ticks are not monotone");
        }
        if (id == 0 || id < -180 || id > 1200 || kind > 5 || reason > 2 ||
            worker > 5 || attempt > 3) {
            free(bytes); return fail("invalid event fields");
        }
        previous = tick;
        if (index == 0) first_id = id;
        last_id = id;
        kinds[kind]++;
    }
    printf("{\"events\":%u,\"lastTick\":%u,\"firstId\":%d,\"lastId\":%d,"
           "\"arrive\":%u,\"start\":%u,\"ack\":%u,\"dead\":%u,"
           "\"delay\":%u,\"rejoin\":%u}\n",
           count, previous, first_id, last_id, kinds[0], kinds[1], kinds[2],
           kinds[3], kinds[4], kinds[5]);
    free(bytes);
    return 0;
}
