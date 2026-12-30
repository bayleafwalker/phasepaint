/* CLI for a known column order. A general host gets model and columns from
   the publication manifest and supplies them to pp_fifo_bind. */
#include "fifo.h"
#include <errno.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int load(const char *path, uint8_t **bytes, struct pp_samples *stream) {
  FILE *fp = fopen(path, "rb");
  if (!fp) return 0;
  int ok = 0;
  if (!fseek(fp, 0, SEEK_END)) {
    long n = ftell(fp);
    if (n >= 24 && n <= 67108864 && !fseek(fp, 0, SEEK_SET)) {
      *bytes = malloc((size_t)n);
      ok = *bytes && fread(*bytes, 1, (size_t)n, fp) == (size_t)n &&
           pp_samples_open(stream, *bytes, (size_t)n);
    }
  }
  fclose(fp);
  return ok;
}

static int read_time(const char *text, uint64_t *ms) {
  char *end;
  if (*text < '0' || *text > '9') return 0;
  errno = 0;
  uintmax_t value = strtoumax(text, &end, 10);
  if (*end || errno || value > UINT64_C(9007199254740991)) return 0;
  *ms = (uint64_t)value;
  return 1;
}

int main(int argc, char **argv) {
  int single = argc > 3 && !strcmp(argv[3], "--bind");
  int first = single ? 7 : 3;
  if (argc <= first) {
    fputs("usage: fifo_probe FILE MODEL [--bind NAME TYPE UNIT] MS [MS ...]\n", stderr);
    return 2;
  }
  uint8_t *bytes = NULL;
  struct pp_samples stream;
  if (!load(argv[1], &bytes, &stream)) {
    free(bytes);
    fputs("unavailable recording\n", stderr);
    return 1;
  }
  const struct pp_fifo_view view = pp_fifo_bind(&stream, argv[2], pp_fifo_columns, PP_FIFO_COLUMNS);
  int failed = 0;
  for (int i = first; i < argc; ++i) {
    uint64_t ms;
    if (!read_time(argv[i], &ms)) {
      fputs("unavailable time\n", stdout);
      failed = 1;
      continue;
    }
    const struct pp_fifo_frame frame = pp_fifo_at(&view, ms);
    printf("%" PRIu64, ms);
    for (int c = 0; c < (single ? 1 : PP_FIFO_CHANNELS); ++c) {
      const struct pp_fifo_binding binding = {
        single ? argv[4] : pp_fifo_columns[c],
        single ? argv[5] : "u32",
        single ? argv[6] : (c == 2 ? "workers" : "messages")
      };
      const struct pp_fifo_value answer = pp_fifo_resolve(&frame, &binding);
      if (answer.status != PP_FIFO_OK) {
        printf(" unavailable %s", pp_fifo_status_name(answer.status));
        failed = 1;
        break;
      }
      printf(" %" PRIu32, answer.value);
    }
    putchar('\n');
  }
  free(bytes);
  return failed;
}
