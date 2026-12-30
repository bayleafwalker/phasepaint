#include "phasepaint.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// Every output word and mask bit is checked against full native frames.
// The unaligned target must leave row padding and guard bytes intact.
int main(void) {
    const size_t limit=32*1024*1024;
    uint8_t *input=malloc(limit);
    assert(input);
    size_t size=fread(input,1,limit,stdin);
    pp_scene *scene;
    pp_renderer *r,*reference;
    assert(size && size<limit && !ferror(stdin));
    assert(!pp_open(input,size,NULL,&scene));
    free(input);
    assert(!pp_create_renderer(scene,&reference));
    int indexed=pp_create_indexed_grid(scene,3440*1440,96*48,&r)==PP_OK;
    if(!indexed)assert(!pp_create_layer_view(scene,3440*1440,&r));
    uint32_t source[96*48];
    const unsigned left=indexed?697:0,top=indexed?303:0;
    pp_target full={(uint8_t*)source,sizeof source,96*4};
    const size_t shapes[][2]={{3440,1440},{257,117},{117,257},{3440,1},{1,1440},{9,7},{64,17}};
    size_t tested=0;
    for(size_t i=0;i<sizeof shapes/sizeof shapes[0];i++){
        const size_t w=shapes[i][0],h=shapes[i][1],pitch=w*4+7;
        size_t count=((w+7)/8)*((h+7)/8);
        uint8_t *storage=malloc(h*pitch+2);
        uint32_t *prior=calloc(w*h,4),*cells=malloc(count*4),*changed=malloc(count*4);
        assert(storage && prior && cells && changed);
        memset(storage,0xab,h*pitch+2);
        pp_target target={storage+1,h*pitch,pitch};
        pp_patch_layout layout={0};
        pp_indexed_state state={0};
        uint32_t *adaptive=malloc(w*h*4);
        assert(adaptive);
        for(size_t t=0;t<12;t++){
            pp_request q={t==11?UINT64_MAX:t*181,{left,top,96,48},96,48,NULL,0};
            uint64_t bits,expected;
            assert(!pp_render(reference,&q,&full,&expected));
            q.world=(pp_rect64){left+t%4,top+t%3,t<5?81:t<9?73:1,t<5?39:t<9?41:1};
            q.output_width=w;
            q.output_height=h;
            assert(!pp_render(r,&q,&target,&bits) && bits==expected);
            memset(changed,0,count*4);
            for(size_t y=0;y<h;y++){
                const size_t sy=q.world.y+(2*y+1)*q.world.height/(2*h);
                uint8_t *row=target.rgba+y*pitch;
                for(size_t x=0;x<w;x++){
                    size_t sx=q.world.x+(2*x+1)*q.world.width/(2*w);
                    uint32_t ink=source[(sy-top)*96+sx-left];
                    assert(!memcmp(row+4*x,&ink,4));
                    if(!t || ink!=prior[y*w+x])changed[(y/8)*((w+7)/8)+x/8]=1;
                }
                for(size_t j=4*w;j<pitch;j++)assert(row[j]==0xab);
            }
            assert(storage[0]==0xab && storage[h*pitch+1]==0xab);
            pp_patch_layout saved=layout;
            assert(pp_patch_sequence(r,&q,prior,w*h,cells,count-1,&layout,&bits,0)==PP_INVALID);
            assert(!memcmp(&saved,&layout,sizeof saved));
            assert(!pp_patch_sequence(r,&q,prior,w*h,cells,count,&layout,&bits,0));
            assert(bits==expected && !memcmp(cells,changed,4*count));
            for(size_t y=0;y<h;y++)assert(!memcmp(prior+y*w,target.rgba+y*pitch,4*w));
            if(indexed){
                pp_indexed_state before=state;
                assert(pp_update_indexed(r,&q,adaptive,w*h-1,cells,count,&state)==PP_INVALID);
                assert(!memcmp(&state,&before,sizeof state));
                memset(cells,0xee,count*4);
                assert(!pp_update_indexed(r,&q,adaptive,w*h,cells,count,&state));
                assert(!memcmp(adaptive,prior,w*h*4));
                if(!state.full) assert(!memcmp(cells,changed,4*count));
                else for(size_t j=0;j<count;j++)assert(cells[j]==0xeeeeeeee);
                assert(!pp_update_indexed(r,&q,adaptive,w*h,cells,count,&state));
                assert(!state.full);
                for(size_t j=0;j<count;j++)assert(cells[j]==0);
            }else assert(pp_update_indexed(r,&q,adaptive,w*h,cells,count,&state)==PP_UNSUPPORTED);
            tested++;
        }
        free(adaptive);free(changed);free(cells);free(prior);free(storage);
    }
    printf("%zu magnified native views matched source pixels, dirty cells, events and row guards\n",tested);
    pp_destroy_renderer(r);
    pp_destroy_renderer(reference);
    pp_close(scene);
}
