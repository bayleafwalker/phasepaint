"""PFA1 transport. Zstandard over scene bodies and an album-wide indexed tile table."""
from compression import zstd
import array, gzip, hashlib, io, struct, sys, zlib

W,H=1720,720
N=W*H
TILE=8
GRID=N//(TILE*TILE)
MAX_SCENE=35<<20
MAX_ALBUM=128<<20
PREFIX=1072

def require(ok,why):
    if not ok:
        raise ValueError(why)

def words(*v):
    return struct.pack("<"+"I"*len(v),*v)

def compact(raw):
    """Filter native author output, keeping the decoded QFP1 words unchanged."""
    require(sys.byteorder=="little" and raw[:4]==b"QFP1","expected little-endian QFP1")
    from PIL import Image
    rgb=Image.frombytes("RGBA",(W,H),raw[24:24+4*N])
    if not rgb.getcolors(256):
        return raw
    # First-use order follows the JS recorder, making its index tiles shareable.
    lookup={}
    plane=memoryview(raw)[24:24+4*N].cast("I")
    index=bytes(lookup.setdefault(v,len(lookup)) for v in plane)
    table=words(*lookup).ljust(1024,b"\0")
    tracks=struct.unpack_from("<I",raw,16)[0]
    require(1<=tracks<=64,"bad track count")
    result=bytearray(b"QFP2"+words(2+4*tracks,0,6)+raw[:24]+words(1,N)+table+index)
    pos=24+4*N
    for track in range(tracks):
        require(pos+12<=len(raw),"short track")
        n,width,banks=struct.unpack_from("<III",raw,pos)
        end=pos+12+8*n+4*(width*banks+384)
        require(0<n<=N and end<=len(raw),"bad track")
        offsets=memoryview(raw)[pos+12:pos+12+4*n].cast("I")
        gaps=array.array("I", (v-offsets[i-1] if i else v for i,v in enumerate(offsets)))
        keys=memoryview(raw)[pos+12+4*n:pos+12+8*n].cast("I")
        result.extend(words(0,3)+raw[pos:pos+12]+words(5,n)+gaps.tobytes())
        result.extend(words(2,n)+array.array("H",keys).tobytes())
        # Combine the final palette and the empty sprite command lists.
        if track+1==tracks:
            end=len(raw)
        start=pos+12+8*n
        result.extend(words(0,(end-start)//4)+raw[start:end])
        pos=end
    return bytes(result)

def unpack_gzip(blob):
    gz=zlib.decompressobj(31)
    try:
        raw=gz.decompress(blob,MAX_SCENE+1)
    except zlib.error as exc:
        raise ValueError("invalid gzip") from exc
    require(gz.eof and not gz.unused_data and len(raw)<=MAX_SCENE and
            raw[:4] in (b"QFP1",b"QFP2"),"invalid or oversized pack")
    return raw

def bounded(path,limit):
    with path.open("rb") as f:
        data=f.read(limit+1)
    require(len(data)<=limit,"input exceeds limit")
    return data

def tile_rows():
    for y in range(0,H,TILE):
        for x in range(0,W,TILE):
            yield y*W+x

def write(out,paths):
    require(1<=len(paths)<=32,"expected 1..32 packs")
    tiles={}
    payload=bytearray()
    plain=bytearray(words(len(paths),0))
    for path in paths:
        raw=unpack_gzip(bounded(path,MAX_SCENE))
        require(len(plain)+40+len(raw)<=MAX_ALBUM,"album exceeds limit")
        plain.extend(words(0,len(raw)))
        plain.extend(hashlib.sha256(raw).digest())
        plain.extend(raw)
        indexed=raw[:4]==b"QFP2" and raw[8:16]==words(0,6) and raw[40:48]==words(1,N)
        payload.extend(words(int(indexed),len(raw)))
        payload.extend(hashlib.sha256(raw).digest())
        if indexed:
            require(len(raw)>=PREFIX+N,"short indexed plate")
            plane=raw[PREFIX:PREFIX+N]
            payload.extend(raw[:PREFIX])
            prev=0
            for start in tile_rows():
                tile=b"".join(plane[i:i+TILE] for i in range(start,start+W*TILE,W))
                current=tiles.setdefault(tile,len(tiles))
                payload.extend(words((current-prev)&0xffffffff))
                prev=current
            payload.extend(raw[PREFIX+N:])
        else:
            payload.extend(raw)
        require(len(payload)+64*len(tiles)+8<=MAX_ALBUM,"album exceeds limit")
    body=words(len(paths),len(tiles))+b"".join(tiles)+payload
    frame=zstd.compress(body,level=16)
    if tiles:
        alternate=zstd.compress(plain,level=16)
        if len(alternate)<len(frame):
            body,frame=plain,alternate
            tiles.clear()
    data=b"PFA1"+hashlib.sha256(body).digest()+frame
    require(len(data)<=MAX_ALBUM,"compressed album exceeds limit")
    with out.open("xb") as f:
        f.write(data)
    print(f"{len(paths)} scenes, {len(tiles)} shared tiles, {len(data)} bytes")

def extract(data,index):
    require(data[:4]==b"PFA1","bad album magic")
    frame=data[36:]
    try:
        size=zstd.get_frame_info(frame).decompressed_size
        require(size is not None and 8<=size<=MAX_ALBUM and zstd.get_frame_size(frame)==len(frame),
                "invalid frame size")
        decoder=zstd.ZstdDecompressor(options={zstd.DecompressionParameter.window_log_max:27})
        body=decoder.decompress(frame,MAX_ALBUM+1)
        require(decoder.eof and len(body)==size,"incomplete album")
    except zstd.ZstdError as exc:
        raise ValueError("invalid Zstandard frame") from exc
    require(hashlib.sha256(body).digest()==data[4:36],"damaged album")
    f=io.BytesIO(body)
    def take(n):
        block=f.read(n)
        require(len(block)==n,"truncated record")
        return block
    count,ntiles=struct.unpack("<II",take(8))
    require(0<=index<count<=32 and ntiles<=GRID*count,"invalid directory or index")
    tiles=take(ntiles*64)
    for i in range(count):
        mode,size=struct.unpack("<II",take(8))
        require(mode<=1 and 8<=size<=MAX_SCENE,"invalid scene header")
        checksum=take(32)
        if mode:
            require(size>=PREFIX+N,"short plate")
            prefix=take(PREFIX)
            gaps=take(GRID*4)
            tail=take(size-PREFIX-N)
            if i!=index:
                continue
            plane=bytearray(N)
            tile=0
            for start,(gap,) in zip(tile_rows(),struct.iter_unpack("<I",gaps),strict=True):
                tile=(tile+gap)&0xffffffff
                require(tile<ntiles,"tile outside dictionary")
                j=tile*64
                for pos in range(start,start+W*TILE,W):
                    plane[pos:pos+TILE]=tiles[j:j+TILE]
                    j+=TILE
            raw=prefix+plane+tail
        else:
            raw=take(size)
        if i==index:
            require(hashlib.sha256(raw).digest()==checksum,"scene checksum")
            result=raw
    require(not f.read(1),"trailing records")
    return result

def read(path,index):
    data=bounded(path,MAX_ALBUM)
    if data.startswith(b"PFA1"):
        return gzip.compress(extract(data,index),compresslevel=1,mtime=0)
    require(index==0,"single pack")
    unpack_gzip(data)
    return data
