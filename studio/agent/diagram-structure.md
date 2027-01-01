# Build an interactive diagram

An ordinary Drawing desk proposal edits visible labels, styles and motion. Choose `mode: "structure"` for geometry, bindings, connections and cues. A structural batch validates each step on a private copy and increments the source revision once. Failure leaves the original intact.

Run this example at the repository root with Node 24. It starts with an empty drawing and creates two views of a transfer. The counter belongs to the second cue. The connector is shared.

```sh
node --input-type=module <<'JS'
import {blank, edit, compare, inspect, portable} from './studio/agent/diagram.mjs'
import {writeFileSync} from 'node:fs'

const box = (id, x, y, text) => ({
  id, type:'box', x, y, w:200, h:100, text, tone:'ocean',
  size:24, lang:'en', align:'center'
})
const before = blank()
const operations = [
  {op:'retitleCue', id:'start', title:'Transfer', caption:'Follow a message.'},
  {op:'add', item:box('source', 80, 180, 'Producer')},
  {op:'add', item:box('target', 660, 180, 'Consumer')},
  {op:'add', item:{id:'flow', type:'link', from:'source', to:'target',
    route:'straight', reverse:false, tone:'pine', period:1500}},
  {op:'addCue', id:'end', title:'Delivery', caption:'Compare the queue snapshots.'},
  {op:'add', cue:'end', item:box('counter', 660, 330, 'Received')},
  {op:'rebind', cue:'end', id:'counter', binding:{signal:'done', type:'u32', unit:'messages'}}
]
const after = edit(before, operations, [], {mode:'structure'})
console.log(compare(before, after))
console.log(inspect(after, {cue:'end'}).objects.find(o => o.id==='counter'))
writeFileSync('transfer.json', JSON.stringify(after), {flag:'wx'})
writeFileSync('transfer.html', portable(after), {flag:'wx'})
JS
```

Open `transfer.html` offline and choose Delivery. The retries snapshot shows 764 received messages. Select No signal to see Unavailable. The queue snapshots are fixed observations, independent of the moving dot. Use `transfer.json` as `source` with `kind: "diagram"` to resume editing in Studio.

## Structural operations

A batch contains 1–32 operations. Item operations address shared objects by default. Put `cue` on an individual operation to target an overlay. A request-level cue narrows which overlays the batch can edit. Shared edits still affect all views.

| Operation | Fields and effect |
| --- | --- |
| `add` | `item` is one full [Drawing desk object](../../experiments/materials/studio/reader.mjs). Create endpoints before links. |
| `useMaterial` | Insert a [captured group](drawing-material.md) with `material`, `ids` and, as required, `at`, `ports` and `signals`. Each member counts towards the batch limit. Use `cue` to place the group in one view. |
| `remove` | `id` identifies an item. Remove or redirect its connectors first. |
| `move` | `id`, `x`, `y` set the top-left corner of a label or ink bounds on the 960 × 540 page. Links follow their endpoints. |
| `order` | `id` and zero-based `index` set authored order in that scope. The reader draws links, shapes and ink in separate passes. |
| `rebind` | For a link, give `id`, `from`, `to`. Shared links require shared endpoints. Overlay links can also target local shapes. For a label, give `id` and a queue `binding`, or `null` to remove it. |
| `addCue`, `retitleCue` | Give `id`, `title`, `caption`. New cues start empty. |
| `removeCue` | Give `id`. Its overlay goes with it. Keep at least one cue. |

Structural protections accept existing item or cue IDs. A protected link retains both its endpoint geometry and its accessible route description. A protected cue covers its shared content too. Comparison reports added, removed and reordered items, affected cues and route descriptions. Reordering refers to surviving items crossing one another. Removing an earlier object alone leaves their relative order unchanged.
