class_name PhasepaintBackground
extends TextureRect

## A drop-in background for Blood-compiled LFB1 spans. The scene clock is
## external to the painting. Call seek_sample() for deterministic scrubbing.
signal markers_changed(active: PackedStringArray)

@export_file("*.qfp.gz") var program_path: String
@export var autoplay := true

const STRIDE := 1720
const MAX_BYTES := 32 * 1024 * 1024
const EVENT_WORDS := 54

var sample_rate := 0
var current_sample := -1
var active_markers := PackedStringArray()
var frame: Image
var uploads := 0
var _words := PackedInt64Array()
var _layers := PackedInt32Array()
var _slots := PackedInt32Array()
var _colors: Array[Color] = []
var _events := PackedStringArray()
var _turns := PackedInt64Array()
var _epoch := 0
var _start_sample := 0

func _ready() -> void:
    texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
    stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
    expand_mode = TextureRect.EXPAND_IGNORE_SIZE
    mouse_filter = Control.MOUSE_FILTER_IGNORE
    set_process(false)
    if not program_path.is_empty():
        if not load_program(program_path):
            push_error("Rejected Phasepaint program " + program_path)
        elif autoplay:
            play()

func load_program(path: String) -> bool:
    var file := FileAccess.open(path, FileAccess.READ)
    if not file or file.get_length() > MAX_BYTES:
        return false
    var packed := file.get_buffer(file.get_length())
    return install(packed.decompress_dynamic(MAX_BYTES, FileAccess.COMPRESSION_GZIP))

static func _color(n: int) -> Color:
    return Color8(n & 255, (n >> 8) & 255, (n >> 16) & 255)

# Compare unsigned u32 products in two limbs to stay inside signed int64.
static func _less(a: int, b: int, c: int, d: int) -> bool:
    var lo_a := (a & 65535) * b
    var lo_c := (c & 65535) * d
    var hi_a := (a >> 16) * b + (lo_a >> 16)
    var hi_c := (c >> 16) * d + (lo_c >> 16)
    return hi_a < hi_c or (hi_a == hi_c and (lo_a & 65535) < (lo_c & 65535))

static func _phase(t: int, modulus: int, step: int, offset: int) -> int:
    var x := t % modulus
    var high := ((x >> 16) * step) % modulus
    return ((high << 16) + (x & 65535) * step + offset) % modulus

# Validate every pose before replacing the current painting.
func install(raw: PackedByteArray) -> bool:
    if raw.size() < 32 or raw.size() > MAX_BYTES or raw.size() % 4:
        return false
    var n := raw.size() >> 2
    var data := PackedInt64Array()
    data.resize(n)
    for i in n:
        data[i] = raw.decode_u32(i*4)
    if data[0] != 0x3142464c or data[1] < 1 or data[1] > STRIDE or data[2] < 1 or data[2] > 720:
        return false
    if data[3] < 1 or data[3] > 1000 or data[4] > 64 or data[5] < 1 or data[5] > 64 or data[6] > 64 or data[7] >> 24 != 255:
        return false
    var at := 8
    if at + 3*data[4] + EVENT_WORDS*data[6] > n:
        return false
    for i in data[4]:
        if data[at+1] >= data[at] or data[at+2] >= data[at]:
            return false
        at += 3
    var names := PackedStringArray()
    for i in data[6]:
        if data[at] >= data[4] or data[at+1] >= data[at+2] or data[at+3] >= data[at+4]:
            return false
        if not (_less(data[at+1],data[at+4],data[at+3],data[at+2]) or _less(data[at+3],data[at+2],data[at+1],data[at+4])):
            return false
        var length := data[at+5]
        if length == 0 or length > 48:
            return false
        var label := ""
        for j in length:
            var b := data[at+6+j]
            if not ((b >= 97 and b <= 122) or (j > 0 and ((b >= 48 and b <= 57) or b == 45))):
                return false
            label += String.chr(b)
        if names.has(label):
            return false
        names.append(label)
        at += EVENT_WORDS
    var layers := PackedInt32Array()
    var colors: Array[Color] = []
    var work := 0
    for i in data[5]:
        if at+5 > n or data[at] >> 24 != 255:
            return false
        layers.append(at)
        colors.append(_color(data[at]))
        var clock := data[at+1]
        var poses := data[at+2]
        if poses == 0 or poses > 384 or (clock >= data[4] and (clock != 64 or poses != 1)):
            return false
        var base := at+3
        at = base+poses+1
        if at > n or data[base] != at:
            return false
        for p in poses:
            var stop := data[base+p+1]
            if stop < at or stop > n or (stop-at)%2:
                return false
            var last := 0
            while at < stop:
                var a := data[at]
                var b := data[at+1]
                var row := a/STRIDE
                if a < last or b <= a or row >= data[2] or b > row*STRIDE + data[1]:
                    return false
                last = b
                work += b-a
                if work > 64000000:
                    return false
                at += 2
    if at != n:
        return false
    set_process(false)
    _words = data
    _layers = layers
    _events = names
    _colors = colors
    _slots.resize(data[5])
    _slots.fill(-1)
    _turns.resize(data[4])
    frame = Image.create_empty(data[1],data[2],false,Image.FORMAT_RGBA8)
    texture = ImageTexture.create_from_image(frame)
    sample_rate = data[3]
    uploads = 0
    seek_sample(0)
    return true

func play() -> void:
    if sample_rate:
        _start_sample = current_sample
        _epoch = Time.get_ticks_usec()
        set_process(true)

func pause() -> void:
    set_process(false)

func _process(_delta: float) -> void:
    var usec := Time.get_ticks_usec()-_epoch
    var elapsed := (usec/1000000)*sample_rate + (usec%1000000)*sample_rate/1000000
    if elapsed > 0x7fffffffffffffff - _start_sample:
        pause()
        return
    var tick := _start_sample + elapsed
    if tick != current_sample and is_visible_in_tree():
        _draw_sample(tick)

func seek_sample(tick: int) -> bool:
    if tick < 0 or not sample_rate:
        return false
    _epoch = Time.get_ticks_usec()
    _start_sample = tick
    _draw_sample(tick)
    return true

func _draw_sample(tick: int) -> void:
    current_sample = tick
    var at := 8
    for i in _turns.size():
        _turns[i] = _phase(tick,_words[at],_words[at+1],_words[at+2])
        at += 3
    var markers := PackedStringArray()
    for label in _events:
        var clock := _words[at]
        var d := _words[8+clock*3]
        var x := _turns[clock]
        var after := not _less(x,_words[at+2],d,_words[at+1])
        var before := _less(x,_words[at+4],d,_words[at+3])
        var regular := _less(_words[at+1],_words[at+4],_words[at+3],_words[at+2])
        if (after and before) if regular else (after or before):
            markers.append(label)
        at += EVENT_WORDS
    var dirty := false
    for i in _layers.size():
        at = _layers[i]
        var clock := _words[at+1]
        var slot := 0 if clock == 64 else _turns[clock]*_words[at+2]/_words[8+clock*3]
        if slot != _slots[i]:
            _slots[i] = slot
            dirty = true
    if dirty:
        frame.fill(_color(_words[7]))
        for i in _layers.size():
            at = _layers[i]+3+_slots[i]
            for j in range(_words[at],_words[at+1],2):
                var a := _words[j]
                frame.fill_rect(Rect2i(a%STRIDE,a/STRIDE,_words[j+1]-a,1),_colors[i])
        texture.update(frame)
        uploads += 1
    if markers != active_markers:
        active_markers = markers
        markers_changed.emit(markers)
