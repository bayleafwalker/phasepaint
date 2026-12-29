#include "night.h"
#include <math.h>
#include <stdio.h>
#include "plate.h"

int pp_night_valid(const pp_night_view *r) {
    if(!r||(r->profile!=PP_FIELD&&r->profile!=PP_MAIL))return 0;
    uint64_t w=r->profile==PP_FIELD?3440000:68800;
    uint64_t h=r->profile==PP_FIELD?1440000:28800;
    return r->width && r->height && r->width <= w && r->height <= h
        && r->x <= w-r->width && r->y <= h-r->height
        && r->output_width && r->output_height
        && r->output_width <= 3440 && r->output_height <= 1440;
}

// Same 16 ramps as web/night.js. Retain the within-turn argument order
// before rounding to the nearest even byte, including exact half steps.
void pp_night_inks(uint64_t tick, uint8_t rgba[1024]) {
    static const unsigned stops[16][2]={
        {0x6a548c,0xf8bbbc},{0x875260,0xffbb58},{0xffb547,0xffffbf},{0x4c456f,0xaebce0},
        {0x743133,0xfc7841},{0x388b9e,0xb8e3cc},{0xbc5851,0xffda7c},{0x451c39,0xed6655},
        {0x121c36,0x2f4d75},{0x1c3455,0x4184a0},{0x325771,0x7ec3ca},{0x8d4760,0xf8916a},
        {0xdd6550,0xfff4a8},{0x703649,0xc14d3c},{0xe09862,0xfff3b1},{0x524465,0xf6b48c}
    };
    static const unsigned speed[]={7,5,11,3,13,5,3,6,1,2,3,4,7,5,2,1};
    unsigned t=tick%5760;
    for(unsigned i=0;i<256;i++){
        unsigned row=i/16, k=(i+(t/360)*speed[row])%16;
        double u=.5-.5*cos(6.283185307179586*(k+(t%360)*speed[row]/360.)/16.);
        for(unsigned j=0;j<3;j++){
            unsigned shift=16-8*j;
            int a=(stops[row][0]>>shift)&255,b=(stops[row][1]>>shift)&255;
            rgba[i*4+j]=(uint8_t)nearbyint(a+(b-a)*u);
        }
        rgba[i*4+3]=255;
    }
}

static int attach(GLuint p, GLenum type, const char *src){
    const char *pieces[]={"#version 300 es\n",src};
    GLuint s=glCreateShader(type);
    if(!s)return 0;
    glShaderSource(s,2,pieces,NULL);
    glCompileShader(s);
    GLint ok=0;
    glGetShaderiv(s,GL_COMPILE_STATUS,&ok);
    if(ok)glAttachShader(p,s);
    else{
        char log[4096]={0};
        glGetShaderInfoLog(s,sizeof log,NULL,log);
        fprintf(stderr,"%s\n",log);
    }
    glDeleteShader(s);
    return ok;
}

void pp_night_close(pp_night *n){
    glDeleteTextures(1,&n->palette);
    glUseProgram(0);
    glDeleteProgram(n->program);
    *n=(pp_night){0};
}

int pp_night_open(pp_night *n){
    *n=(pp_night){0};
    GLuint p=n->program=glCreateProgram();
    if(!p||!attach(p,GL_VERTEX_SHADER,
        "void main(){vec2 v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(2.0*v-1.0,0.,1.);}")
        ||!attach(p,GL_FRAGMENT_SHADER,plate))goto fail;
    glLinkProgram(p);
    GLint ok=0;
    glGetProgramiv(p,GL_LINK_STATUS,&ok);
    if(!ok){
        char log[4096]={0};
        glGetProgramInfoLog(p,sizeof log,NULL,log);
        fprintf(stderr,"%s\n",log);
        goto fail;
    }
    n->origin=glGetUniformLocation(p,"originPixel");
    n->extent=glGetUniformLocation(p,"extent");
    n->resolution=glGetUniformLocation(p,"resolution");
    n->time=glGetUniformLocation(p,"time");
    n->drift=glGetUniformLocation(p,"drift");
    if(n->drift<0||n->origin<0||n->extent<0||n->resolution<0||n->time<0)goto fail;
    glActiveTexture(GL_TEXTURE0);
    glGenTextures(1,&n->palette);
    glBindTexture(GL_TEXTURE_2D,n->palette);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);
    glTexStorage2D(GL_TEXTURE_2D,1,GL_RGBA8,16,16);
    if(glGetError()==GL_NO_ERROR)return 1;
fail:
    pp_night_close(n);
    return 0;
}

int pp_night_draw(const pp_night *n, const pp_night_view *r){
    if(!n||!n->program||!pp_night_valid(r))return 0;
    uint8_t rgba[1024];
    pp_night_inks(r->tick,rgba);
    glUseProgram(n->program);
    glDisable(GL_DITHER);
    glViewport(0,0,r->output_width,r->output_height);
    glUniform2i(n->origin,r->x,r->y);
    glUniform2i(n->extent,r->width,r->height);
    glUniform2i(n->resolution,r->output_width,r->output_height);
    glUniform1i(n->drift,r->profile==PP_FIELD?-1-(int)(r->tick%3440000):0);
    glUniform1f(n->time,(r->tick%5760)/5760.f);
    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_2D,n->palette);
    glTexSubImage2D(GL_TEXTURE_2D,0,0,0,16,16,GL_RGBA,GL_UNSIGNED_BYTE,rgba);
    glDrawArrays(GL_TRIANGLES,0,3);
    return glGetError()==GL_NO_ERROR;
}
