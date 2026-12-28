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
