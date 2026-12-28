extends SceneTree

const Background := preload("res://addons/phasepaint/background.gd")
const PACK := "res://north-mole.qfp.gz"

func _initialize() -> void:
    var scene := Background.new()
    scene.autoplay = false
    root.add_child(scene)
    if not scene.load_program(PACK) or scene.sample_rate != 144:
        quit(1)
        return
    var raw := FileAccess.get_file_as_bytes(PACK).decompress_dynamic(33554432,FileAccess.COMPRESSION_GZIP)
    var event := 8+raw.decode_u32(16)*3
    var layer := event+54
    var runs := raw.decode_u32((layer+3)*4)
    for mutation in [[0,0],[1,0],[2,721],[3,1001],[4,65],[5,65],[6,65],[7,0],[8,0],[event,64],[event+2,0],[event+5,49],[event+6,32],[layer+2,385],[layer+3,runs+1],[runs+1,97],[raw.size()/4-1,0xffffffff]]:
        var corrupt := raw.duplicate()
        corrupt.encode_u32(mutation[0]*4,mutation[1])
        if scene.install(corrupt):
            push_error("Invalid word accepted at index " + str(mutation[0]))
            quit(2)
            return
    if scene.install(raw.slice(0,-1)) or scene.seek_sample(-1) or scene.current_sample != 0:
        quit(3)
        return
    scene.seek_sample(1)
    if scene.uploads != 1:
        quit(4)
        return
    if Background._phase(9223372036854775807,4294967295,4294967294,4294967294) != 2147483647:
        quit(5)
        return
    if not Background._less(4294967294,4294967294,4294967295,4294967294):
        quit(6)
        return
    for tick in [0,1,71,72,144,287,288,299,300,719,720,2880,1000000000000,9007199254740991,0]:
        scene.seek_sample(tick)
        var hash := HashingContext.new()
        hash.start(HashingContext.HASH_SHA256)
        hash.update(scene.frame.get_data())
        print("sample ",tick," ",hash.finish().hex_encode()," ",",".join(scene.active_markers))
    var first := scene.frame.get_data()
    var start := scene.uploads
    var started := Time.get_ticks_usec()
    for tick in range(1,2881):
        scene.seek_sample(tick)
        if scene.active_markers.has("passing-light") != (tick%720 >= 288 and tick%720 < 300):
            quit(7)
            return
    var changes := scene.uploads-start
    if first != scene.frame.get_data() or changes == 0 or changes >= 2880:
        quit(8)
        return
    print("loop 2880 samples, ", changes," changed pose sets, ",Time.get_ticks_usec()-started," us")
    print("verified")
    quit(0)
