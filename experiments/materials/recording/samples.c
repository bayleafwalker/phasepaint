/* C99 implementation of FORMAT.md. No heap, alignment or endian assumptions. */
#include "samples.h"

static uint32_t word(const uint8_t *p) {
  return (uint32_t)p[0] | (uint32_t)p[1]<<8 | (uint32_t)p[2]<<16 | (uint32_t)p[3]<<24;
}
static uint32_t offset(const struct pp_samples *s, uint32_t block) {
  return word(s->data + 16 + 4*block);
}

int pp_samples_open(struct pp_samples *s, const uint8_t *data, size_t n) {
  if (!s) return 0;
  *s = (struct pp_samples){0};
  if (!data || n < 24 || n > 67108864 ||
      data[0]!='M' || data[1]!='T' || data[2]!='S' || data[3]!='1') return 0;
  struct pp_samples x = {data, word(data+4), word(data+8), word(data+12)};
  if (!x.step_ms || x.step_ms>86400000 || !x.rows || x.rows>4194304 ||
      !x.signals || x.signals>16) return 0;
  uint32_t blocks=(x.rows+255)/256, pos=20+blocks*4;
  if (pos>n || offset(&x,0)!=pos || offset(&x,blocks)!=n) return 0;
  for (uint32_t i=0; i<blocks; ++i) {
    uint32_t stop=offset(&x,i+1), last=0;
    pos+=4*x.signals;
    if (stop>n || pos>stop) return 0;
    while (pos<stop) {
      if (stop-pos<3) return 0;
      uint32_t local=data[pos], fields=data[pos+1]+256u*data[pos+2];
      if (local<=last || i*256+local>=x.rows || !fields || (fields>>x.signals)) return 0;
      pos+=3;
      for (;fields;fields&=fields-1) pos+=4;
      if (pos>stop) return 0;
      last=local;
    }
  }
  *s=x;
  return 1;
}

int pp_samples_at(const struct pp_samples *s, uint64_t ms, uint32_t *out, size_t cap) {
  if (!s || !s->data || !out || cap<s->signals || ms>UINT64_C(9007199254740991)) return 0;
  uint64_t time=ms/s->step_ms;
  uint32_t row=time<s->rows?(uint32_t)time:s->rows-1;
  const uint8_t *p=s->data+offset(s,row/256), *end=s->data+offset(s,row/256+1);
  for (uint32_t k=0;k<s->signals;++k,p+=4) out[k]=word(p);
  while (p<end && p[0]<=row%256) {
    uint32_t fields=p[1]+256u*p[2];
    p+=3;
    for (uint32_t k=0;fields;++k,fields>>=1)
      if (fields&1) { out[k]=word(p); p+=4; }
  }
  return 1;
}
