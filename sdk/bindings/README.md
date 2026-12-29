# Named edition bookmarks

A host can carry a saved moment between editions and review every changed
binding before touching the player. The library uses plain JavaScript with no
DOM, clock, fetch or storage dependency. Both studio players accept compact and named links.
The optional panel uses the DOM and leaves the conversion library independent.

~~~js
import {fragment, parseFragment} from './index.mjs'
import {readWaymarks, trailRequest, waymarks, writeWaymarks} from './editions.mjs'

const saved = readWaymarks('#v1.28c747d7.3599,1,617,6')
const url = fragment(waymarks, saved)
const opened = parseFragment(waymarks, url)
const {request, lit} = trailRequest(opened)
const legacy = writeWaymarks(opened)
~~~

Apply each lamp patch in far-to-near order using `lit` and pass `request`
to each tile renderer. In [Waymarks](../../studio/trail/controls/), lamp IV
is bit zero. A null walk follows time and zero holds the walkers at the start.

For [The Last Coal](../../studio/ember/evening/), use `readCoal(player, hash)`
and `writeCoal(player, saved)` with an open hearth player. Blood checks the
legacy fragment against the loaded edition. `hearthRequest(saved)` returns
`{sample, controls}` for `player.draw(sample, controls)`. A null age follows
time. The three log settings follow the rear, right and front logs.

## Edition changes

The host supplies trusted schemas and a plan. Give each changed schema a new
edition ID. Verify the loaded media and clock directory before applying a
bookmark. CRC identifiers detect accidental mixups and provide no authenticity.
Never derive a plan from an incoming URL.

~~~js
import {migrate} from './index.mjs'
import {coal, billets} from './editions.mjs'

// The destination activates per-log lighting. Explicitly choose full strength
// for each new multiplier. An old bookmark alone cannot make this choice.
const add = {}
for (const log of ['rear', 'right', 'front'])
  for (const effect of ['drop', 'ember', 'glow']) add[log+'-'+effect] = 100
const result = migrate(coal, billets, savedFire, {
  painting: coal.painting, from: coal.edition, to: billets.edition,
  route: {}, retire: {}, add
})
~~~

- `bookmark(schema, sample, controls)` creates a complete named snapshot.
  `restore(schema, data)` validates a parsed snapshot. Fields carry a semantic
  unit, inclusive integer maximum, and nullability. Samples run from zero
  through `end` inclusive. A schema allows 64 clocks and 128 fields.
- The URL starts with `#named1.` followed by URI-encoded compact JSON in
  the order version, painting, edition, sample, controls. Version is 1.
  Control keys use JavaScript's ordinary JSON order after lexical sorting.
  Accept only canonical fragments up to 16 KiB. Bind names to stable meanings.
- Equal names retain their values. A route such as
  `{'lamp-ii':['flame','spill']}` copies one value into two switches.
  A one-element list renames a control. Every removed control without a route
  needs a reason in `retire`. Every new unmapped field needs a value in `add`.
- `result.saved` is the complete new bookmark. Show `result.changes` before
  applying it. Retired entries preserve the old value and reason. For each
  target clock index i, `result.clockSources[i]` gives its old index. The
  mapping assumes the artist preserved each clock's meaning and period.
- Changed clock sets, timelines, incompatible field types, missing values,
  duplicate writes and stale editions throw before producing a result.
  The host must supply an explicit conversion for incompatible semantics.
  A successful migration preserves settings. Changed lighting can alter pixels.

Run `node sdk/bindings/index.test.mjs` for the self-contained suite. The split
lamp and reversed directory are test edits. To check all 18 tile directories,
the lamp checksum and legacy Blood round trips against local trusted builds,
run `node sdk/bindings/check.mjs WAYMARKS_SITE HEARTH_BILLETS_SITE`.
The latter loads the built hearth player and Wasm from the second directory.

## Transfer a saved moment

Open the transfer panel in either editor. Choose **Use current settings** or
paste a bookmark and choose **Preview**. The panel reads only the fragment.
Preview lists the destination edition, sample and resolved controls. Editing
the text cancels the prepared request. **Apply and save named link** pauses
the painting and replaces the fragment. The ordinary bookmark button still
writes a compact link.

Waymarks separates each of the four original rain settings into three
independent switches. A saved shower can keep the same lamps and held
travellers while the artist removes mist. The mapping retains the source
plate checksum and gives the new named schema a weather suffix. A different
plate can use its own compact links but needs an explicit binding to support
named transfers.

The Last Coal retains the original lighting model for old bookmarks.
Choosing individual logs explicitly adds nine 100% multipliers. The new
lighting follows the falling timber, so even these neutral settings can
change the picture. Existing individual settings survive a second transfer.
The two studio offline commands also accept named URLs. A separate Python
reader checks the exact field set, spelling, types and bounds before passing
compact settings to the existing native paths. Neither reader visits the URL.

Build Waymarks into `$OUT/rain` and The Last Coal into `$OUT/fire`.
The native library must exist under `sdk/native/out`. Use a Python with
Pillow and set CHROME to Chromium. Run from the repository root.

~~~sh
node sdk/bindings/index.test.mjs
node sdk/bindings/check-named.mjs "$OUT"
node sdk/bindings/check-panel.mjs "$OUT"
~~~

The local browser run compared both named links against fresh native 4K
output and exercised invalid previews while offline. At sample 3599 with
the travellers held at 617 and the middle two lamps lit, all eight rain
combinations gave distinct frames and all matched the native renderer.
The split of rain controls and the addition of per-log lighting are working
editor revisions. Clock reordering and splitting a lamp remain fixture cases.
