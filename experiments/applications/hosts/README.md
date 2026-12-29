# Wall-clock host and disconnected LED pilots

This directory contains two independently runnable browser surfaces. Both load
the same compiled `north-mole.qfp.gz` LFB1 program and Lifeblood Wasm kernel:

- `wallpaper.html` presents the painting as an ambient frame.
- `dashboard.html` presents its own browser host plus a disconnected 32 × 32
  LED simulation with an adjustable local clock offset.

Each page creates a separate Lifeblood instance and computes the sample from
its own Unix UTC clock. They share the same compiled painting and integer
driver rates, not a frame stream. No cross-host messages are sent. The pack,
Wasm and decompression streams are byte bounded before the program is opened.

Serve the repository root and open either page:

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

Then visit `http://127.0.0.1:8080/experiments/applications/hosts/` for the
overview, or open either surface directly. The dashboard's skew slider changes
only its simulated node's clock. Playback hashes are calculated once per wall
second with a 32-bit integer fingerprint; the animation path does not hash the
full frame on every refresh.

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

## Future manual trial threshold

Only consider an opt-in manual usage trial if five independent people
voluntarily report that they used one of the surfaces on at least three
separate days. Count only those reports in aggregate: no telemetry, identity
list, passive use tracking, or outreach to reach the threshold. No such usage
reports have been collected.

## Scope

These are software feasibility pilots. They do not measure real multi-host
clock discipline, hardware output, LED brightness, deployment integration,
physical use, audience demand, or user response. No physical or user tests have
been run, and no external outreach or public platform claims have been made.
