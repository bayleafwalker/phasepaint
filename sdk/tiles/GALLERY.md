# Retiring UHD paintings between visits

Use the default player for offline playback. Pausing an offscreen print
preserves the decoder and all nine tiles. To recover memory when a reader
leaves a gallery page, opt into a dedicated worker and retire it on hide.
The worker owns its decoder and drawing canvas. The host owns the sample
clock, bitmap destination and policy for reopening.

```js
import {get} from './host.mjs'
import {openGallery} from './gallery.mjs'
const wire=await get('edition.pt',undefined,128)
const view=await openGallery(wire,{canvas,retireHidden:true})
try {
  await view.draw(617)
  // Await each draw before submitting the next sample.
} finally {
  view.close()
}
```

Supply a fresh 3840 × 2160 canvas with the same `data-ground` attribute as
the print. Use a same-origin `base` directory ending in / if the media
lives separately from the page. The host must allow module workers.
`signal` cancels opening or closes the active worker. Closing also clears
the canvas width. An interrupted draw rejects with AbortError. Check
`view.closed` before resuming and reopen on a new canvas when needed.
With `retireHidden:true` the host must retain or refetch the print when
visible again. This policy trades immediate offline resume for earlier
memory recovery.

The worker uses the same Blood renderer. It hands a complete ImageBitmap
to the display, reusing unchanged tile pixels when assembling the next
frame. This adds one UHD framebuffer to the host reservation, 31.64 MiB
per view, and additional presentation work. The default player uses
partial damage updates. Use `memoryPlan(wire,'gallery')` to quote the
worker reservation. Both hosts use the same parent pool in one module
instance. Closing releases the reservation immediately. Actual process
memory can fall later.

## What Chromium retained

One run per print and mode, Linux, headed Chromium 159.0.8154.107 on
Xvfb. The editions match the [PT01 observations](README.md#local-observations).
All values below are MiB. Observations are increments in proportional
set size (PSS) across the Chromium processes since the warmed two-tab
baseline. The reservation columns are calculated buffer allowances.

| Print and mode | Resident reservation | Opening reservation | Highest sampled open | Hidden | Third close | Third cancellation |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Cobalt, page | 337.6 | 465.5 | 400.6 | 385.8 | 326.0 | 77.3 |
| Cobalt, worker | 369.3 | 497.1 | 407.3 | 86.6 | 83.9 | 84.0 |
| Rain, page | 434.3 | 573.9 | 539.9 | 450.2 | 479.6 | 175.1 |
| Rain, worker | 466.0 | 605.6 | 502.1 | 83.9 | 89.1 | 86.3 |

The page retained the loaded print while hidden. The worker retired
on hide. Both modes explicitly closed each view and discarded its canvas.
By the third close the page had zero charged bytes and still retained
326 and 480 MiB above baseline. Worker retirement reduced both to under
90 MiB on this run. The fire's third interrupted load cost slightly
more with the worker. Peak savings and immediate reclamation are not
guaranteed. The direct host's active PSS could exceed its resident
reservation even though all sampled open peaks fit their respective
opening allowances.

### Reproduce

Use an updated local print site built with the two gallery modules.
Set CHROME to Chromium and DISPLAY to a local X display or Xvfb.
Run from the root with D pointing to the print directory.

```sh
node sdk/tiles/check-gallery.mjs "$D"
node sdk/tiles/bench-memory.mjs "$D"
node sdk/tiles/bench-memory.mjs "$D" --worker
```

The check compares complete bitmap pixels to native samples 617, 617,
3599 and 0, including an unchanged redraw and a loop boundary. It also
forces budget rejection, concurrent draws and interruption. The process
benchmark starts a fresh profile and loopback server and uses Chromium's
debugging pipe. An actual second tab must make the first report hidden.
The benchmark opens and draws sample 617 three times, hides the first
open for a second, closes each, then interrupts three more opens while
the server holds the fifth plate. It checks the reservation after each
step. Forced garbage collection is diagnostic and occurs only at the end.

The JSON records bytes. SystemInfo.getProcessInfo identifies the browser,
renderers, GPU process and services. Linux smaps_rollup supplies PSS,
private clean plus dirty bytes, and RSS. RSS can count shared pages
multiple times. PSS can vary as other processes start and stop. Sampling
reads the processes in sequence, waits about 60 ms between reads and
takes a final reading 250 ms after each operation. Short-lived peaks can
escape the sample. This excludes the Node harness, child processes outside
Chromium's reported list, unreported graphics memory and display power.
Repeat on the target device before sizing a gallery.
