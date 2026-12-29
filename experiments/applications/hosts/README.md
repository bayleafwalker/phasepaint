# Synchronized paintings on wallpaper and dashboards

[Wallpaper](wallpaper.html) · [Clock dashboard](dashboard.html) · [Hold Last Ferry at the east turn](dashboard.html?scene=last-ferry&phase=crossing:1/4)

Both surfaces play North Mole by default. Choose Last Ferry or Reed Light to change paintings. Set a named phase such as `crossing:1/4 wind:-1/3` and press **Hold**. The ferry and wind stop at those exact positions while the current continues. **Follow UTC** releases every hold. Pause freezes the surface. Resume, return from sleep and page restoration seek directly to the current wall time. The selection, explicit holds and link to the other surface update together. A failed switch keeps the last usable painting and offers retry. A newer selection cancels a pending load.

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
