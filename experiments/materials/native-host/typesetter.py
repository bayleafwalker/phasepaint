"""Small ctypes bridge to the Cairo and Pango C APIs used by the handout."""

import ctypes as c
import os
import sys

from gles import API


PTR, INT, DOUBLE, TEXT = c.c_void_p, c.c_int, c.c_double, c.c_char_p
SCALE = 1024

cairo = API("libcairo.so.2")
pango = API("libpango-1.0.so.0")
pangocairo = API("libpangocairo-1.0.so.0")
gobject = API("libgobject-2.0.so.0")

for spec in [
    ("cairo_version_string", TEXT),
    ("cairo_pdf_surface_create", PTR, TEXT, DOUBLE, DOUBLE),
    ("cairo_pdf_surface_set_metadata", None, PTR, INT, TEXT),
    ("cairo_surface_finish", None, PTR),
    ("cairo_surface_destroy", None, PTR),
    ("cairo_surface_status", INT, PTR),
    ("cairo_status_to_string", TEXT, INT),
    ("cairo_create", PTR, PTR),
    ("cairo_destroy", None, PTR),
    ("cairo_get_source", PTR, PTR),
    ("cairo_pattern_set_filter", None, PTR, INT),
    ("cairo_surface_write_to_png", INT, PTR, TEXT),
    ("cairo_image_surface_create_for_data", PTR, PTR, INT, INT, INT, INT),
]:
    cairo.bind(*spec)

_COMMANDS = {
    "move_to": (DOUBLE, DOUBLE), "line_to": (DOUBLE, DOUBLE),
    "translate": (DOUBLE, DOUBLE), "scale": (DOUBLE, DOUBLE),
    "arc": (DOUBLE, DOUBLE, DOUBLE, DOUBLE, DOUBLE),
    "rectangle": (DOUBLE, DOUBLE, DOUBLE, DOUBLE),
    "set_source_rgb": (DOUBLE, DOUBLE, DOUBLE),
    "set_line_width": (DOUBLE,), "set_line_join": (INT,), "set_line_cap": (INT,),
    "rotate": (DOUBLE,), "set_source_surface": (PTR, DOUBLE, DOUBLE),
    "save": (), "restore": (), "clip": (), "close_path": (), "new_sub_path": (),
    "fill": (), "fill_preserve": (), "stroke": (), "paint": (), "show_page": (),
}
for key, parameters in _COMMANDS.items():
    cairo.bind("cairo_" + key, None, PTR, *parameters)


class Rectangle(c.Structure):
    _fields_ = [(name, INT) for name in ("x", "y", "width", "height")]


for spec in [
    ("pango_version_string", TEXT),
    ("pango_font_description_from_string", PTR, TEXT),
    ("pango_font_description_set_absolute_size", None, PTR, DOUBLE),
    ("pango_font_description_set_weight", None, PTR, INT),
    ("pango_font_description_free", None, PTR),
    ("pango_language_from_string", PTR, TEXT),
    ("pango_context_set_language", None, PTR, PTR),
    ("pango_layout_get_context", PTR, PTR),
    ("pango_layout_set_font_description", None, PTR, PTR),
    ("pango_layout_set_auto_dir", None, PTR, INT),
    ("pango_layout_set_alignment", None, PTR, INT),
    ("pango_layout_set_width", None, PTR, INT),
    ("pango_layout_set_wrap", None, PTR, INT),
    ("pango_layout_set_text", None, PTR, TEXT, INT),
    ("pango_layout_get_extents", None, PTR, PTR, c.POINTER(Rectangle)),
    ("pango_layout_get_unknown_glyphs_count", INT, PTR),
    ("pango_layout_get_line_count", INT, PTR),
    ("pango_layout_get_line_readonly", PTR, PTR, INT),
    ("pango_layout_line_get_start_index", INT, PTR),
    ("pango_layout_line_get_length", INT, PTR),
]:
    pango.bind(*spec)
pangocairo.bind("pango_cairo_create_layout", PTR, PTR)
pangocairo.bind("pango_cairo_show_layout", None, PTR, PTR)
gobject.bind("g_object_unref", None, PTR)


def version():
    return {"cairo": cairo.cairo_version_string().decode(), "pango": pango.pango_version_string().decode()}


def check(status):
    if status:
        raise RuntimeError(cairo.cairo_status_to_string(status).decode())


class Context:
    def __init__(self, path, width, height, title):
        self.surface = cairo.cairo_pdf_surface_create(os.fsencode(path), width, height)
        check(cairo.cairo_surface_status(self.surface))
        cairo.cairo_pdf_surface_set_metadata(self.surface, 0, title.encode("utf-8"))
        cairo.cairo_pdf_surface_set_metadata(self.surface, 5, b"1970-01-01T00:00:00Z")
        self.pointer = cairo.cairo_create(self.surface)
        self.images = []

    def __getattr__(self, name):
        if name not in _COMMANDS:
            raise AttributeError(name)
        return lambda *arguments: getattr(cairo, "cairo_" + name)(self.pointer, *arguments)

    def close(self):
        cairo.cairo_destroy(self.pointer)
        cairo.cairo_surface_finish(self.surface)
        status = cairo.cairo_surface_status(self.surface)
        cairo.cairo_surface_destroy(self.surface)
        check(status)


class Layout:
    def __init__(self, context, text, font, size, width, align, language, strong):
        self.pointer = pangocairo.pango_cairo_create_layout(context.pointer)
        desc = pango.pango_font_description_from_string(font.encode())
        pango.pango_font_description_set_absolute_size(desc, size * SCALE)
        pango.pango_font_description_set_weight(desc, 600 if strong else 400)
        pango.pango_layout_set_font_description(self.pointer, desc)
        pango.pango_font_description_free(desc)
        pango.pango_context_set_language(pango.pango_layout_get_context(self.pointer),
                                         pango.pango_language_from_string(language.encode()))
        pango.pango_layout_set_auto_dir(self.pointer, True)
        pango.pango_layout_set_alignment(self.pointer, ("start", "center", "end").index(align))
        pango.pango_layout_set_width(self.pointer, round(width * SCALE))
        pango.pango_layout_set_wrap(self.pointer, 2)  # PANGO_WRAP_WORD_CHAR
        self.data = text.encode("utf-8")
        pango.pango_layout_set_text(self.pointer, self.data, len(self.data))

    def __enter__(self):
        return self

    def __exit__(self, *_):
        gobject.g_object_unref(self.pointer)

    @property
    def height(self):
        bounds = Rectangle()
        pango.pango_layout_get_extents(self.pointer, None, c.byref(bounds))
        return bounds.height / SCALE

    @property
    def missing(self):
        return pango.pango_layout_get_unknown_glyphs_count(self.pointer)

    @property
    def lines(self):
        for i in range(pango.pango_layout_get_line_count(self.pointer)):
            line = pango.pango_layout_get_line_readonly(self.pointer, i)
            begin = pango.pango_layout_line_get_start_index(line)
            length = pango.pango_layout_line_get_length(line)
            yield self.data[begin:begin + length].decode("utf-8")

    def show(self, context):
        pangocairo.pango_cairo_show_layout(context.pointer, self.pointer)


def png_image(context, path, rgba, w, h):
    # Cairo RGB24 stores a native-endian, four-byte word per pixel.
    rgb = bytearray(len(rgba))
    for channel, index in enumerate((2, 1, 0) if sys.byteorder == "little" else (1, 2, 3)):
        rgb[index::4] = rgba[channel::4]
    data = (c.c_uint8 * len(rgb)).from_buffer(rgb)
    context.images.append(data)
    image = cairo.cairo_image_surface_create_for_data(data, 1, w, h, w * 4)
    try:
        check(cairo.cairo_surface_write_to_png(image, os.fsencode(path)))
        context.save()
        context.set_source_surface(image, 0, 0)
        cairo.cairo_pattern_set_filter(cairo.cairo_get_source(context.pointer), 3)
        context.paint()
        context.restore()
    finally:
        cairo.cairo_surface_destroy(image)
