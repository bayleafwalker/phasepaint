# Voltage and timing

Start with `run('open', {project:'cpu', example:'timing'})`. This diagram uses invented levels and ticks to explain a feedback loop. It has no hardware calibration or operating recommendations.

![A late arrival and a frozen monitor](examples/timing.png)

## Try a stale reading

1. Open the **Measure** cue. At voltage 3, frequency 3 and added delay 1, the result arrives after eight ticks. The deadline is nine ticks.
2. Select **Freeze monitor**, then increase added delay to 3. The actual margin changes from +1 to −1. The recovery unit retries while the controller still sees +1 and holds its level.
3. Unfreeze the monitor and select **Adjust**. Choose **Apply feedback** once. Voltage rises to 4, the result meets the deadline exactly and recovery becomes idle.
4. Switch to **Recover** or scrub the animation. Neither operation changes the simulated inputs. **Reset inputs** returns to the authored values and retains the current cue and time.

Play starts a three-second illustration of the feedback route and a sweep across the ruler. It starts paused. A cue highlights components and supplies a caption. Cue changes leave the animation running. Simulation decisions advance only on request. The meter and text summary use the same readings. On narrow screens the caption and summary remain available at reading size.

## Query and edit

From the repository root with Node and the Studio dependencies available, save this as a module or pass it to `node --input-type=module` on standard input.

```js
import {writeFile} from 'node:fs/promises'
import {run} from './studio/agent/index.mjs'

const project = 'cpu'
const {revision,digest} = await run('open', {project,example:'timing'})
const view = {project,cue:'recover',ms:900,state:{freeze:true,heldMargin:1,delay:3}}
const {inspection} = await run('inspect', view)
console.log(inspection.description, inspection.signals)
const {data} = await run('export', {...view,format:'portable'})
await writeFile('timing.html',Buffer.from(data,'base64'))

const edit = await run('edit', {
  project,revision,digest,intent:'Start with a late path',protect:['clock'],
  operations:[{id:'path',set:{delay:3}}]
})
console.log(edit.evidence)
```

Open the HTML directly. It embeds the selected view and all controls. The export can run offline. The proposal stays pending and separate from the exported view. Use a Studio bundle to retain editable history. The Studio preview also supports component selection, sharing and comparisons. A comparison carries only the simulation overrides you set, so untouched defaults come from each revision.

## Source and signals

`phasepaint.timing/1` is a diagram with five stable components, three stable cues and an authored `state`. An optional partial `state` on inspect, frame render, review and portable or player export overrides individual inputs for that observation. The timing reader rejects queue snapshots. The Drawing desk continues to handle mail and blank diagrams.

| Component | Restricted settings beyond `text` | Rule |
|---|---|---|
| `controller` | `voltage` 1–5 | Raise one level for a negative reading. Lower one for at least two spare ticks. Clamp to 1–5. |
| `clock` | `frequency` 1–5 | Deadline equals 12 minus frequency. |
| `path` | `delay` 0–6 | Arrival equals 10 minus voltage plus added delay. |
| `monitor` | `freeze` boolean, `heldMargin` −12 to 12 | Report deadline minus arrival, or the held reading when frozen. |
| `recovery` | None | Retry only when arrival exceeds the deadline, independently of the monitor. |

All numeric inputs are integers. The browser captures the actual margin on freeze. For deterministic queries and proposals, supply the held reading explicitly or retain the authored `heldMargin`, initially +1. The SDK reports `signals.period`, `propagation`, `margin`, `measuredMargin`, `nextVoltage`, `action`, `violation` and `recovery`. Its `turn` is the animation fraction derived from `ms`, initially 620 ms. Object records list input dependencies and editable fields. Edits check protected object values, including computed consequences, across the three views.

Component labels accept 1–22 characters. In structure mode the recipe allows `retitleCue` on `measure`, `control` and `recover` with a title up to 20 characters and a caption up to 100. The component roles and their wiring are fixed by the model. The authored data contains no executable expressions. To introduce a different mechanism, implement a trusted model reader with its own validation, inspection and display rules. Keep the revision and proposal adapter in `diagram.mjs`.

Run `node --test studio/agent/timing.test.mjs` with Chromium available to Playwright or set `CHROME` to the browser executable.
