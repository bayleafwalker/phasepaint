"""Render one bounded spatial viewport in a native Mesa EGL pbuffer."""

import ctypes as c
from base64 import b64decode


class API:
    def __init__(self, library):
        self.library = c.CDLL(library)

    def bind(self, name, result, *parameters):
        function = getattr(self.library, name)
        function.restype = result
        function.argtypes = parameters
        setattr(self, name, function)


_PTR = c.c_void_p
_INT = c.c_int
_UINT = c.c_uint
_FLOAT = c.c_float
_IP = c.POINTER(_INT)
_TEXT = c.c_char_p

_EGL_NONE = 0x3038
_RGBA = 0x1908
_UBYTE = 0x1401
_TEXTURE_2D = 0x0DE1
_TEXTURE0 = 0x84C0


def egl_api():
    egl = API("libEGL.so.1")
    for spec in [
        ("eglGetPlatformDisplay", _PTR, _UINT, _PTR, _PTR),
        ("eglInitialize", _UINT, _PTR, _IP, _IP),
        ("eglBindAPI", _UINT, _UINT),
        ("eglChooseConfig", _UINT, _PTR, _IP, c.POINTER(_PTR), _INT, _IP),
        ("eglCreatePbufferSurface", _PTR, _PTR, _PTR, _IP),
        ("eglCreateContext", _PTR, _PTR, _PTR, _PTR, _IP),
        ("eglMakeCurrent", _UINT, _PTR, _PTR, _PTR, _PTR),
        ("eglDestroySurface", _UINT, _PTR, _PTR),
        ("eglDestroyContext", _UINT, _PTR, _PTR),
        ("eglTerminate", _UINT, _PTR),
        ("eglGetError", _INT),
    ]:
        egl.bind(*spec)
    return egl


def gl_api():
    gl = API("libGLESv2.so.2")
    for spec in [
        ("glGetString", _TEXT, _UINT),
        ("glGetError", _UINT),
        ("glCreateShader", _UINT, _UINT),
        ("glShaderSource", None, _UINT, _INT, c.POINTER(_TEXT), _IP),
        ("glCompileShader", None, _UINT),
        ("glGetShaderiv", None, _UINT, _UINT, _IP),
        ("glGetShaderInfoLog", None, _UINT, _INT, _IP, _PTR),
        ("glDeleteShader", None, _UINT),
        ("glCreateProgram", _UINT),
        ("glAttachShader", None, _UINT, _UINT),
        ("glLinkProgram", None, _UINT),
        ("glGetProgramiv", None, _UINT, _UINT, _IP),
        ("glGetProgramInfoLog", None, _UINT, _INT, _IP, _PTR),
        ("glUseProgram", None, _UINT),
        ("glGetUniformLocation", _INT, _UINT, _TEXT),
        ("glUniform4i", None, _INT, _INT, _INT, _INT, _INT),
        ("glUniform2i", None, _INT, _INT, _INT),
        ("glUniform1i", None, _INT, _INT),
        ("glUniform1f", None, _INT, _FLOAT),
        ("glGenTextures", None, _INT, c.POINTER(_UINT)),
        ("glActiveTexture", None, _UINT),
        ("glBindTexture", None, _UINT, _UINT),
        ("glTexParameteri", None, _UINT, _UINT, _INT),
        ("glTexImage2D", None, _UINT, _INT, _INT, _INT, _INT, _INT, _UINT, _UINT, _PTR),
        ("glDrawArrays", None, _UINT, _INT, _INT),
        ("glReadPixels", None, _INT, _INT, _INT, _INT, _UINT, _UINT, _PTR),
        ("glViewport", None, _INT, _INT, _INT, _INT),
        ("glDisable", None, _UINT),
    ]:
        gl.bind(*spec)
    return gl


def attrs(*values):
    return (_INT * (len(values) + 1))(*values, _EGL_NONE)


def check_egl(egl, operation, status):
    if not status:
        raise RuntimeError(f"{operation} failed with EGL code {egl.eglGetError():#x}")
    return status


def program(gl, fragment):
    vertex = """
void main() {
    vec2 position = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(2.0 * position - 1.0, 0.0, 1.0);
}
"""
    ident = gl.glCreateProgram()
    for stage, source in [(0x8B31, vertex), (0x8B30, fragment)]:
        shader = gl.glCreateShader(stage)
        body = _TEXT(("#version 300 es\n" + source).encode("utf-8"))
        gl.glShaderSource(shader, 1, c.byref(body), None)
        gl.glCompileShader(shader)
        success = _INT()
        gl.glGetShaderiv(shader, 0x8B81, c.byref(success))
        if not success.value:
            log = c.create_string_buffer(4096)
            gl.glGetShaderInfoLog(shader, len(log), None, log)
            raise RuntimeError("GLES shader compilation failed: " + log.value.decode("utf-8", "replace"))
        gl.glAttachShader(ident, shader)
        gl.glDeleteShader(shader)
    gl.glLinkProgram(ident)
    success = _INT()
    gl.glGetProgramiv(ident, 0x8B82, c.byref(success))
    if not success.value:
        log = c.create_string_buffer(4096)
        gl.glGetProgramInfoLog(ident, len(log), None, log)
        raise RuntimeError("GLES program linking failed: " + log.value.decode("utf-8", "replace"))
    gl.glUseProgram(ident)
    return lambda name: gl.glGetUniformLocation(ident, name.encode("ascii"))


def draw(gl, painting):
    w, h = painting["size"]
    camera = painting["camera"]
    live = painting["live"]
    uniform = program(gl, painting["shader"])
    gl.glDisable(0x0BD0)  # Dither, as in the WebGL renderer.
    gl.glViewport(0, 0, w, h)
    textures = (_UINT * 2)()
    gl.glGenTextures(2, textures)
    for index, name in enumerate(("inks", "frozen")):
        gl.glActiveTexture(_TEXTURE0 + index)
        gl.glBindTexture(_TEXTURE_2D, textures[index])
        for field in (0x2800, 0x2801):
            gl.glTexParameteri(_TEXTURE_2D, field, 0x2600)
        palette = (_UINT * 256).from_buffer_copy(b64decode(painting[name]))
        gl.glTexImage2D(_TEXTURE_2D, 0, 0x8058, 16, 16, 0, _RGBA, _UBYTE, palette)
        gl.glUniform1i(uniform(name), index)
    gl.glUniform2i(uniform("originPixel"), camera["x"], camera["y"])
    gl.glUniform2i(uniform("extent"), camera["w"], camera["h"])
    gl.glUniform2i(uniform("resolution"), w, h)
    gl.glUniform4i(uniform("motionBounds"), live["x"], live["y"], live["x"] + live["w"], live["y"] + live["h"])
    gl.glUniform2i(uniform("offsetPixels"), *painting["offset"])
    gl.glUniform1f(uniform("clockPhase"), painting["phase"])
    gl.glUniform1i(uniform("drift"), int(painting["world"] == "field"))
    gl.glDrawArrays(0x0004, 0, 3)
    rgba = (c.c_ubyte * (w * h * 4))()
    gl.glReadPixels(0, 0, w, h, _RGBA, _UBYTE, rgba)
    error = gl.glGetError()
    if error:
        raise RuntimeError(f"Native GLES readback failed with GL code {error:#x}")
    renderer = gl.glGetString(0x1F01).decode("utf-8", "replace")
    data = bytes(rgba)
    stride = w * 4
    return b"".join(data[row * stride:(row + 1) * stride] for row in reversed(range(h))), renderer


def render(painting):
    """Return top-down RGBA. The EGL allocation depends only on output size."""
    egl = egl_api()
    # EGL_PLATFORM_SURFACELESS_MESA and EGL_OPENGL_ES_API.
    display = check_egl(egl, "Surfaceless display", egl.eglGetPlatformDisplay(0x31DD, None, None))
    check_egl(egl, "EGL initialisation", egl.eglInitialize(display, None, None))
    surface, context = None, None
    try:
        check_egl(egl, "OpenGL ES binding", egl.eglBindAPI(0x30A0))
        config, count = _PTR(), _INT()
        specs = attrs(0x3033, 1, 0x3040, 0x0040, 0x3024, 8, 0x3023, 8, 0x3022, 8, 0x3021, 8)
        check_egl(egl, "RGBA8 GLES3 configuration", egl.eglChooseConfig(display, specs, c.byref(config), 1, c.byref(count)))
        if not count.value:
            raise RuntimeError("No RGBA8 GLES3 pbuffer configuration")
        w, h = painting["size"]
        surface = check_egl(egl, "Pbuffer creation", egl.eglCreatePbufferSurface(display, config, attrs(0x3057, w, 0x3056, h)))
        context = check_egl(egl, "GLES3 context creation", egl.eglCreateContext(display, config, None, attrs(0x3098, 3)))
        check_egl(egl, "Make GLES context current", egl.eglMakeCurrent(display, surface, surface, context))
        return draw(gl_api(), painting)
    finally:
        egl.eglMakeCurrent(display, None, None, None)
        if context:
            egl.eglDestroyContext(display, context)
        if surface:
            egl.eglDestroySurface(display, surface)
        egl.eglTerminate(display)
