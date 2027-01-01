// Access the generated Blood entry point only in a test copy of the archive.
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

extern uint32_t pn_mix(uint32_t a, uint32_t b, uint32_t t);

static uint32_t channel(unsigned a, unsigned b, unsigned t) {
    return (a*(255-t)+b*t+127)/255;
}

int main(void) {
    int inject=getenv("PP_BAD_MIX")!=NULL;
    // Each lane visits all 256^3 triples. The two packed lanes move
    // in different orders, with both low and high byte extremes represented.
    for(unsigned t=0;t<256;t++) for(unsigned a=0;a<256;a++) for(unsigned b=0;b<256;b++) {
        unsigned u=(b+73)&255, v=(255-a);
        uint32_t src=(a<<16)|(b<<8)|u, dst=(b<<16)|(a<<8)|v;
        uint32_t expected=(channel(a,b,t)<<16)|(channel(b,a,t)<<8)|channel(u,v,t);
        uint32_t actual=pn_mix(src,dst,t);
        if(inject && t==1 && a==255 && b==0) actual^=1;
        if(actual!=expected){
            fprintf(stderr,"mix(%06x,%06x,%u) gave %06x, expected %06x\n",
                    src,dst,t,actual,expected);
            return 1;
        }
    }
    puts("Blood RGB blend matched all 16,777,216 triples per channel");
}
