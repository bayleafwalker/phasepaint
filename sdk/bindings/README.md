# Named edition bookmarks

A host can carry a saved moment between editions and review every changed
binding before touching the player. The library uses plain JavaScript with no
DOM, clock, fetch or storage dependency. The existing studio players still
consume their original fragments. The host chooses whether to save a named
fragment or convert the settings back for those players.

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
