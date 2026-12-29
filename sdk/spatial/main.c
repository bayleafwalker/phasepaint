#include "night.h"
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// Surfaceless Mesa by default. Allow an explicit headless EGL device on
// systems with EXT_platform_device. Never silently substitute a different GPU.
static EGLDisplay display(void){
    const char *index=getenv("PP_EGL_DEVICE");
    if(!index)return eglGetPlatformDisplay(EGL_PLATFORM_SURFACELESS_MESA,EGL_DEFAULT_DISPLAY,NULL);
    if(!*index||strspn(index,"0123456789")!=strlen(index))return EGL_NO_DISPLAY;
    unsigned long i=strtoul(index,NULL,10);
    PFNEGLQUERYDEVICESEXTPROC query=(PFNEGLQUERYDEVICESEXTPROC)eglGetProcAddress("eglQueryDevicesEXT");
    EGLDeviceEXT devices[16];
    EGLint count=0;
    if(!query||!query(16,devices,&count)||i>=(unsigned)count)return EGL_NO_DISPLAY;
    return eglGetPlatformDisplay(EGL_PLATFORM_DEVICE_EXT,devices[i],NULL);
}

static int render(const pp_night_view *r){
    const EGLint attr[]={EGL_SURFACE_TYPE,EGL_PBUFFER_BIT,EGL_RENDERABLE_TYPE,EGL_OPENGL_ES3_BIT,
        EGL_RED_SIZE,8,EGL_GREEN_SIZE,8,EGL_BLUE_SIZE,8,EGL_ALPHA_SIZE,8,EGL_NONE};
    const EGLint pb[]={EGL_WIDTH,r->output_width,EGL_HEIGHT,r->output_height,EGL_NONE};
    const EGLint ctx[]={EGL_CONTEXT_CLIENT_VERSION,3,EGL_NONE};
    EGLDisplay d=display();
    if(!d||!eglInitialize(d,NULL,NULL)){fprintf(stderr,"Requested headless EGL display unavailable\n");return 1;}
    EGLSurface s=EGL_NO_SURFACE;
    EGLContext c=EGL_NO_CONTEXT;
    EGLConfig config;
    EGLint count=0;
    int error=1;
    if(!eglBindAPI(EGL_OPENGL_ES_API)||!eglChooseConfig(d,attr,&config,1,&count)||!count)goto done;
    s=eglCreatePbufferSurface(d,config,pb);
    c=eglCreateContext(d,config,EGL_NO_CONTEXT,ctx);
    if(!s||!c||!eglMakeCurrent(d,s,s,c))goto done;
    fprintf(stderr,"%s / %s\n",glGetString(GL_RENDERER),glGetString(GL_VERSION));
    pp_night n;
    if(!pp_night_open(&n))goto done;
    size_t row=r->output_width*4;
    unsigned char *pixels=malloc(row*r->output_height);
    if(pixels&&pp_night_draw(&n,r)){
        glReadPixels(0,0,r->output_width,r->output_height,GL_RGBA,GL_UNSIGNED_BYTE,pixels);
        error=glGetError()!=GL_NO_ERROR;
        for(size_t y=r->output_height;y>0&&!error;--y)
            error=fwrite(pixels+row*(y-1),1,row,stdout)!=row;
        if(fflush(stdout))error=1;
    }
    free(pixels);
    pp_night_close(&n);
done:
    if(error)fprintf(stderr,"Night Mail render failed (EGL 0x%x)\n",eglGetError());
    eglMakeCurrent(d,EGL_NO_SURFACE,EGL_NO_SURFACE,EGL_NO_CONTEXT);
    if(c)eglDestroyContext(d,c);
    if(s)eglDestroySurface(d,s);
    eglTerminate(d);
    return error;
}

int main(int argc,char **argv){
    if(argc==2&&!strcmp(argv[1],"--inks")){
        uint8_t bytes[1024];
        for(unsigned t=0;t<5760;t++){
            pp_night_inks(t,bytes);
            if(fwrite(bytes,1,sizeof bytes,stdout)!=sizeof bytes)return 1;
        }
        return fflush(stdout)!=0;
    }
    pp_night_profile profile=PP_MAIL;
    if(argc==9&&!strcmp(argv[1],"--field")){profile=PP_FIELD;argc--;argv++;}
    if(argc==8){
        uint64_t args[7];
        for(int i=0;i<7;i++){
            const char *s=argv[i+1];
            if(!*s||strspn(s,"0123456789")!=strlen(s))goto usage;
            errno=0;
            args[i]=strtoull(s,NULL,10);
            if(errno||args[i]>(i>=5?UINT32_MAX:UINT64_MAX))goto usage;
        }
        pp_night_view r={args[0],args[1],args[2],args[3],args[4],args[5],args[6],profile};
        if(pp_night_valid(&r))return render(&r);
    }
usage:
    fprintf(stderr,"usage: night-mail [--field] tick x y world_width world_height output_width output_height\n");
    return 2;
}
