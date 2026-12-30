#include "samples.h"
#include <stdio.h>
#include <stdlib.h>
#include <inttypes.h>
#include <errno.h>

int main(int argc, char **argv) {
  if (argc<2) { fputs("usage: inspect FILE [TIME_MS ...]\n",stderr); return 2; }
  FILE *fp=fopen(argv[1],"rb");
  if (!fp) return 2;
  if (fseek(fp,0,SEEK_END)) { fclose(fp); return 2; }
  long length=ftell(fp);
  if (length<24 || length>67108864) { fclose(fp); return 1; }
  rewind(fp);
  uint8_t *storage=malloc((size_t)length);
  int ok=storage && fread(storage,1,(size_t)length,fp)==(size_t)length;
  fclose(fp);
  if (!ok) { free(storage); return 2; }
  struct pp_samples stream;
  if (!pp_samples_open(&stream,storage,(size_t)length)) { free(storage); return 1; }
  int result=0;
  for (int i=2;i<argc;++i) {
    uint32_t values[16];
    char *end;
    errno=0;
    uintmax_t ms=strtoumax(argv[i], &end, 10);
    if (errno || *end || argv[i][0]<'0' || argv[i][0]>'9' ||
        ms>UINT64_C(9007199254740991) || !pp_samples_at(&stream,ms,values,16)) { result=2; break; }
    for (uint32_t j=0;j<stream.signals;++j)
      printf("%s%" PRIu32,j?" ":"",values[j]);
    putchar('\n');
  }
  free(storage);
  return result;
}
