import hashlib
M = 0xFFFFFFFF
def imul(a, b):
    return (a * b) & M
def mix(a, b):
    v = (a ^ imul(b, 0x9E3779B1)) & M
    v = imul(v ^ (v >> 16), 0x85EBCA6B)
    v = imul(v ^ (v >> 13), 0xC2B2AE35)
    return (v ^ (v >> 16)) & M
def digest(st):
    return hashlib.sha256(bytes(st)).hexdigest()
def run_linear():
    W, H = 61, 37
    kernel = [(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)]
    n = W * H
    st = [1 if mix(5, i) % 2 == 0 else 0 for i in range(n)]
    nbrs = [[((y - dy) % H) * W + (x - dx) % W for dx, dy in kernel]
            for y in range(H) for x in range(W)]
    t = 0
    for want in (1, 2, 255, 1000):
        while t < want:
            st = [st[a] ^ st[b] ^ st[c] ^ st[d] ^ st[e] for a, b, c, d, e in nbrs]
            t += 1
        print("linear %d %s" % (t, digest(st)))
def run_blocks():
    W, H = 96, 48
    n = W * H
    st = [1 if mix(3, i) % 4 == 0 else 0 for i in range(n)]
    plans = [[(by * W + bx, by * W + (bx + 1) % W,
               ((by + 1) % H) * W + bx, ((by + 1) % H) * W + (bx + 1) % W)
              for by in range(p, H, 2) for bx in range(p, W, 2)] for p in (0, 1)]
    t = 0
    for want in (1, 2, 777, 5000):
        while t < want:
            for a, b, c, d in plans[t & 1]:
                v0, v1, v2, v3 = st[a], st[b], st[c], st[d]
                cnt = v0 + v1 + v2 + v3
                if cnt != 2:
                    r = [1 - v0, 1 - v1, 1 - v2, 1 - v3]
                    if cnt == 3:
                        r.reverse()
                    st[a], st[b], st[c], st[d] = r
            t += 1
        print("blocks %d %s" % (t, digest(st)))
def run_growth():
    W, H = 96, 48
    E, seed, density = 900, 11, 4
    n = W * H
    nbrs = [(y * W + (x - 1) % W, y * W + (x + 1) % W,
             ((y - 1) % H) * W + x, ((y + 1) % H) * W + x)
            for y in range(H) for x in range(W)]
    targets = (0, 1, 450, 899, 900, 1350)
    for e in range(max(T // E for T in targets) + 1):
        s = mix(mix(seed, e & M), (e >> 32) & M)
        base = [mix(s, i) for i in range(n)]
        arr = [0 if base[i] % 1024 < density else 65535 for i in range(n)]
        fr = bytearray(1 if a == 0 else 0 for a in arr)
        wants = sorted(T % E for T in targets if T // E == e)
        for m in range(max(wants) + 1):
            if m:
                nf = bytearray(fr)
                for i in range(n):
                    if fr[i]:
                        continue
                    a, b, c, d = nbrs[i]
                    cnt = fr[a] + fr[b] + fr[c] + fr[d]
                    if cnt and (mix(base[i], m) & 15) < cnt:
                        nf[i] = 1
                        arr[i] = m
                fr = nf
            if m in wants:
                T = e * E + m
                st = [1 if arr[i] <= m else 0 for i in range(n)]
                print("growth %d %s" % (T, digest(st)))
run_linear()
run_blocks()
run_growth()
