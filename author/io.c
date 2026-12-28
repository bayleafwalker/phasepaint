#include <stdint.h>
#include <stdio.h>
uint32_t paint_read(uint32_t *p, size_t n) {
    return fread(p,4,n,stdin)==n && getchar()==EOF && !ferror(stdin);
}
uint32_t paint_emit(const uint32_t *p, size_t n) {
    return fwrite(p,4,n,stdout)==n && fflush(stdout)==0;
}
