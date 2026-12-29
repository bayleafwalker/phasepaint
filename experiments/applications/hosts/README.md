# Synchronized paintings on wallpaper and dashboards

[Wallpaper](wallpaper.html) · [Clock dashboard](dashboard.html) · [Hold Last Ferry at the east turn](dashboard.html?scene=last-ferry&phase=crossing:1/4)

Both surfaces play North Mole by default. Choose [Glasswater](dashboard.html?scene=glasswater&phase=boat:1/4%20flight:1/4), Last Ferry or Reed Light to change paintings. Set a named phase such as `crossing:1/4 wind:-1/3` and press **Hold**. The ferry and wind stop at those exact positions while the current continues. **Follow UTC** releases every hold. Pause freezes the surface. Resume, return from sleep and page restoration seek directly to the current wall time. The selection, explicit holds and link to the other surface update together. A failed switch keeps the last usable painting and offers retry. A newer selection cancels a pending load.

The dashboard runs another Blood instance for its 32 × 32 LED simulation. Both instances use the held phases. A simulated clock offset affects the remaining clocks only. The surfaces exchange no messages. A static host serves the Wasm module, the editable collection, program bindings and one gzip LFB1 per selection. All reads and decompression are bounded. The reader verifies both source and compiled digests before using the named slots. Serve on HTTPS or localhost for Web Crypto.

## Supply exact external phases

After the player root reports `data-ready="true"`, use the page-local API from the embedding script.

```js
const host = document.querySelector('[data-player]').phasepaint
await host.select('last-ferry', {crossing:[1,4]})
console.log(host.clocks)
host.drive({crossing:[1n,4n], wind:[-1n,3n]}, {live:true})
host.pause()
host.pause(false)
host.drive()
```

Each call replaces the held set. Missing clocks follow the compiled integer clock rules. Use safe integers or BigInt pairs with a positive denominator that fits u32 after reduction. Unknown names, duplicate form inputs and invalid ratios fail before replacing active values. Live updates coalesce at the next display refresh and leave the address, form and links unchanged. A normal call updates the shareable URL. Use `host.close()` to release animation callbacks, loads and listeners when unmounting. A superseded `select` resolves false. Failed loads reject and preserve the active program.

Run `node studio/serve.mjs` from the repository root and visit [the local overview](http://127.0.0.1:8765/experiments/applications/hosts/). The displayed fingerprint updates once per wall second and on backward seeks. It is a display aid for comparing pixels.

## Verification

The browser exercise replaces the requested pack with a valid pack for the wrong painting. It checks rollback, retry, cancellation, phase holds, page hide and restore, cold reload, live updates and pause. Both pages compare Last Ferry with native Blood `--draw-phases` for fully supplied inputs and a mixed wall-clock pose.

The browser check uses isolated Chromium contexts at 1970-01-01 00:00:00 UTC
and 00:00:01 UTC. It verifies both rendered canvases against the matching
frames from the native player's `--crop-stream demo FRAMES` mode and the JS
LFB1 reader. Repeated dashboard contexts check that an identical node sample
produces identical LED pixels after a cold page launch. A controllable wall
clock then jumps forward and backward, including backward within the same
second; the main and node samples must seek to the new time without replaying
intermediate samples, and the displayed fingerprint must refresh on the
backward sample. Negative node offsets before Unix epoch clamp to sample zero.
The test serves files through Playwright routes, so it needs no local network
listener.

```sh
node --test experiments/applications/hosts/hosts.test.mjs
```

Set `CHROME` when Playwright's cached browser cannot run on the host, and
`PLAYER` to choose a compatible native player executable.

## Learning from repeat use

A future opt-in trial could explore why people return to a surface, how it
fits their day and what makes them stop using it. Treat voluntary reports
as clues for the next iteration. Keep only aggregate observations. No
telemetry, identity lists, passive tracking or outreach. No usage reports
have been collected.

## Scope

These software checks do not measure real multi-host
clock discipline, hardware output, LED brightness, deployment integration,
physical use, audience demand, or user response. No physical or user tests have
been run, and no external outreach or public platform claims have been made.

## Two disconnected clocks

The [matrix check](matrix-check.mjs) exercises two independent Blood readers. One fresh Node process runs Wasm with no stdin and exits before the native process starts. They share the original program and scenario definition. Neither receives the other reader's sample, results or clock corrections. No device, display or radio participates.

Run from the repository root with Node 24 and a Blood build supporting `--phase-stream`.

```sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
node experiments/applications/hosts/matrix-check.mjs
node --test experiments/applications/hosts/matrix.test.mjs
```

The Wasm process evaluates each sample at its earliest integer UTC millisecond. The native process streams authored crops through wrap. An independent mapper checks the digital bytes of every matrix image against the Wasm host. Both use a centred fit on a 32 × 32 grid with black margins, preserving aspect ratio. They sample source pixel centres by nearest neighbour. An input byte x maps to the nearest integer to 255 × (x/255)^(11/5). The dashboard builds the 256-entry table by comparing integer fifth powers at half-integer boundaries. A separate reference uses floating-point exponentiation and checks all 256 entries. No voltage, luminance, panel calibration or PWM enters this comparison.

| Painting | Full loop samples | Pairs differing in drift replay | Peak pixels differing in replay | Exact maximum for 0–6 samples of skew |
| --- | ---: | ---: | ---: | ---: |
| North Mole | 2,880 | 658 | 3 | 3 |
| Last Ferry | 17,280 | 685 | 65 | 65 |
| Reed Light | 189,732 | 731 | 8 | 15 |
| Glasswater | 5,184 | 741 | 43 | 43 |

All 215,076 same-time samples and the four wrap images agreed. The loop is the least common multiple of each compiled clock's modulus divided by its greatest common divisor with its step. The [saved report](matrix-results.json) compares every possible starting sample against offsets zero through six, wrapping around the loop. Reversing the pair covers negative offsets. Counts are changed RGB pixels out of 1,024. The bound holds across repeats under the same phase profile. It excludes manual phase holds, brightness changes and gaps beyond six samples.

The second check models an hour with independent oscillator errors of −18 and +22 ppm. Both readers restart at each 15-minute boundary with new offsets of at most 5 ms relative to each other. Drift is truncated to whole milliseconds toward zero. At most 5 + 900 × 40 / 1000 = 41 ms of relative skew allows at most six samples at 144 Hz. We observed 40 ms maximum. Each scene gets 3,556 paired observations at 1,013 ms intervals within the four runs. Native Blood draws supplied phase pairs from the first simulated clock. Wasm seeks by the other clock. Each result must equal its exact full-loop reference. These are illustrative drift assumptions. The two readers share a workstation.

### Check paired device logs

Use `node experiments/applications/hosts/matrix-check.mjs capture paired.json` to validate a future capture without accessing either device. Acceptable input is a JSON object up to 10 MiB containing the following fields.

| Field | Contents |
| --- | --- |
| `version`, `profile` | Integer 1 and string `rgb32-gamma22` |
| `id`, `packSha256` | Painting slug and SHA-256 of the compressed LFB1 file from the saved report |
| `records` | 1–1,024 paired observations, each with `utc`, `a` and `b` |
| `utc` | Strictly increasing reference Unix milliseconds for each observed pair |
| `a.ms`, `b.ms` | Local Unix milliseconds used to select each captured image. Local times may step backwards. |
| `a.rgb`, `b.rgb` | Standard base64 for 3,072 raw output bytes each, top-left row-major RGB, before wiring transforms or brightness correction |

Timestamps must be nonnegative safe integers. Preserve each node's timestamp from frame selection even if the logger reads it later. The validator uses the known Wasm reader for each local timestamp and reports the first differing record, node, pixel and channel. It also reports observed skew, changed image pairs and largest departure from reference time. A correct image for a wrong clock can still pass per-node validation. Inspect the offset statistics separately. This checks digital traces supplied by the operator. Optical agreement, physical synchronization, capture latency and power remain unmeasured.
