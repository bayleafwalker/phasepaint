# The limits of a tile

Run `node experiments/limits/run.cjs` from the repository root with Playwright, CHROME and a hardware WebGL2 Wayland session. Use `--stall --cpu` to skip timed draws and check that the independent BigInt sample oracle catches the warmup left in the buffer. Use `--cpu` to skip GPU work or `--inject` to flip a byte in GPU readback and see the comparison fail. No patterns are shown on screen.

Each pixel receives a new deterministic hash of x, y and time. It selects among 4,096 keys in 256 banks. The CPU run uses Chromium with GPU disabled, JS for the keys and the shipping Blood Wasm scatter kernel. A separate GPU run computes the equivalent colour entirely in the fragment shader. The browser still submits commands from the CPU. The shader is an experimental second implementation of this operation.

We compared the SHA-256 digests of three complete 1024² RGBA tiles, including the last tile of a 2³² × 2³² address space at tick 2³²−1. All matched. The deliberate error failed. Only the sampled coordinates are tested. Allocating a flat image of that size would be absurd.

| Side | Timed draws | CPU draws/s | GPU draws/s |
| ---: | ---: | ---: | ---: |
| 16 | 4096 | 379,259 | 3,894 |
| 256 | 512 | 929 | 2,051 |
| 1024 | 256 | 178 | 6,184 |

One Ryzen 7 7800X3D and RTX 3090 run with Chromium 159. Eight warmups per size. Each GPU draw includes a one-pixel synchronization read, which dominates tiny jobs. The shortest CPU batch lasted just 10.8 ms. The largest batch covered 268,435,456 changing samples in 1.441 s on CPU and 41.4 ms on GPU. Framebuffer allocation stays bounded. These rates exclude display and full-frame transfer. Asking the native Wayland demo for 1,000 Hz with live stats gave 999 submission intervals in 1.305 s, about 765 calls/s. No physical display rate follows from these numbers.

## Night Mail navigation

From the repository root with Node 24, Playwright and `CHROME` pointing to Chromium, run the viewer without a server.

```sh
node experiments/limits/navigation.cjs --preview
node experiments/giga/bench.cjs --local --software --inhabited-only
node experiments/giga/bench.cjs --local --software --art-only
```

The navigation check forces a 503, stalls the second shader response and restarts the load while switching from Train to Room. It compares 14 entire 860 × 360 frames against fresh shading, checks three world coordinates per frame through a 1:1 camera and requires an actual cache hit. It exercises rapid reversals, idle sleep, four world corners, water, a room, a real mouse wheel, synthetic pinch cancellation, viewport changes through 3440 × 1440, WebGL loss and restoration, and simulated document visibility. Use `--preview` for session-local `/tmp/night-{room,water,edge}.png` captures. Use `--inject` to flip a byte in the room comparison. Use `--hardware` to require hardware rendering.

On Chromium 159 with SwiftShader, all 4,334,400 pixels and 42 sampled coordinates matched. Seventeen alternating pan events produced one submission. The paused view drew zero additional frames over two callbacks. The injected mismatch failed at byte 3439. The room capture exposed an off-centre figure, now framed between the curtains. The sail and water showed continuous ripples, and the corner reached the night sky without a blank strip. The focused gesture check observed 1,183 changed silhouette pixels for the train passenger and 999 in town. Freezing the gesture failed with zero passenger silhouette changes. Hardware mode rejected the software renderer. This run establishes no display cadence or hardware speedup.
