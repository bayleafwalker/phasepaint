# Studio for agents

[Review desk](desk.md) · [Behaviour checks](checks.md) · [Material library](library.md) · [Python SDK](python.md) · [Track and evaluation](TRACK.md) · [Living scene contract](../../experiments/living/) · [Drawing desk](../../experiments/materials/studio/) · [Missing paint](backing.md)

Use Node 24, run `npm ci` in the repository root and install Chromium with `npx playwright install chromium` or set `CHROME` to an installed executable. Chromium is used for diagram previews and browser tests. Run `npm run test:agent`. The [Python backing adapter](backing.md) has its own optional dependencies.

To direct a work in the browser, create or open a project with the CLI or SDK, then run `node studio/agent/http.mjs PROJECT edit` in an interactive terminal. Use the private link locally. [The desk](desk.md) shares pending work with SDK and MCP clients in the same project directory.

Starting from artwork or frames? [Import a PNG, request the missing paint or fit a moving mark](inputs.md). The same calls work from JS, Python, the CLI and MCP.

## Generate an offline demonstration

![Last train at Aava, with the lamp reaching the snow before the carriage](examples/aava.webp)

Run the [demonstration](examples/kit.mjs) from the repository root with a fresh destination.

```sh
node studio/agent/examples/kit.mjs ./studio-examples
node studio/agent/examples/check.mjs ./studio-examples
```

Open `studio-examples/index.html` in a browser and choose **Animate covers** or open any player. The gallery includes four playable works and [a review of 15 pending lamp proposals](candidates.md). All files work offline. The first command reopens the five saved `.bundle.json` files in a fresh SQLite workspace and checks the source digests. The second runs the [recipient checks](examples/check.mjs) in offline Chromium, resumes the projects through the CLI and compares all 32 lamp panels. You can repeat it on an unpacked copy.

To keep editing the river in a private local desk, run the following in a terminal and use the printed link. Substitute `aava`, `retry`, `timing` or `lamps` in both commands for another work. Import once per project name. Use the same home in later sessions and run only the server command.

```sh
export PHASEPAINT_HOME="$PWD/studio-examples/projects"
node studio/agent/cli.mjs open - < ./studio-examples/reach.bundle.json
node studio/agent/http.mjs reach edit
```

| Player | Try it |
| --- | --- |
| [Aava](night-train.md) · `aava.html` | Compare the dimmer waiting room with the original light in `aava.webp` and the selected changes in `aava-review.png`. Studio verifies the affected layers across all 48 train and weather combinations. |
| [Voltage controller](timing.md) · `timing.html` | Freeze a measurement, add delay, then unfreeze and apply feedback. Step through the explanation independently of the simulated state. |
| [Reading a queue](drawing-material.md) · `retry.html` | Find the messages waiting on the retry timer. Switch between an empty inbox and an unavailable reading. The bundle preserves a rejected counter and 15 checks for the correction. |
| [The Last Reach](rehearsal/) · `reach.html` | Hold the skiff and scrub the current. The water carries a reflection made from the station's train headlamp. Examine the accepted structural proposal in `reach-review.png`. |

![The Last Reach, an agent-authored painting of two weirs, a beacon and a skiff](examples/reach.webp)

In **One boat, two ways**, use the two sliders to distinguish the nine observed views from the 87 held out of the fit. Switch to the lift to inspect the requested backing mask. The [exercise](inputs.md) saves both outcomes as editable projects, `observed` and `lifted`.

See [how to direct the crossing](night-train.md), [what still shines after lights out](lights.md) and [how a local worker proposes a mask](jobs/). To run a more controlled study, start with the [authoring benchmark](benchmark.md) and [pixel diagnosis results](diagnosis/).

## Prove a repair

| Bound to tide | Bound to watch | Changes over all independent phases |
| --- | --- | --- |
| ![Lamp at left](examples/before.png) | ![Lamp behind post](examples/after.png) | ![The post stays dark in the difference map](examples/changes.png) |

The [watch brief](../../experiments/applications/tasks/briefs.mjs) asks for a lamp on watch. The harbour example contains the wrong driver. Run this from the repository root. The temporary directory isolates the exercise. Keep the same PHASEPAINT_HOME to resume from a different process.

```sh
export PHASEPAINT_HOME=$(mktemp -d)
node --input-type=module <<'JS'
import {run} from './studio/agent/index.mjs'
import {writeFileSync} from 'node:fs'
const project='dock'
const {revision,digest}=await run('open',{project,example:'harbour'})
const phases={tide:[0,8],watch:[6,8]}
console.log((await run('inspect',{project,phases,pixel:[2,4]})).inspection.owners)
const {proposal}=await run('edit',{project,revision,digest,
  intent:'Bind the lamp to watch and keep the post still',
  operations:[{op:'set',id:'lamp',field:'clock',value:'watch'}],
  checks:[{kind:'driver',target:'lamp',clock:'watch'},
    {kind:'owner',pixel:[8,4],phases,visible:'post',includes:['lamp']}],
  protect:['water','post',[8,0,1,12]]})
const {review,image,playback}=await run('review',{project,proposal,verifyPlayback:true})
if(!review.verification.ok) throw Error('The lamp missed its brief')
if(!playback.ok) throw Error('Playback disagrees with source')
writeFileSync(process.env.PHASEPAINT_HOME+'/review.png',Buffer.from(image.data,'base64'))
console.log(review)
for(const [name,args] of Object.entries({
  before:{revision,phases},after:{proposal,phases},changes:{proposal,mode:'diff'}
})) {
  const {image}=await run('render',{project,...args,scale:16})
  writeFileSync(process.env.PHASEPAINT_HOME+'/'+name+'.png',Buffer.from(image.data,'base64'))
}
console.log(proposal)
JS
```

Look at the comparison sheet in review.png and the three separate PNGs. At this witness the lamp moves from x=2 to x=8, partly behind the post. At equal turns both versions look identical. Check the persisted candidate and accept the exercise after verifying the watch brief.

```sh
node --input-type=module <<'JS'
import {run} from './studio/agent/index.mjs'
import {score} from './experiments/applications/tasks/score.mjs'
const project='dock'
const {revision,digest,proposals:[{proposal}]}=await run('history',{project})
const {source}=await run('export',{project,proposal})
if(!score('watch',Buffer.from(JSON.stringify(source))).pass) throw Error('Watch brief failed')
console.log(await run('history',{project,revision,digest,proposal,action:'accept',actor:'synthetic'}))
JS
node studio/agent/cli.mjs open '{"project":"dock"}'
node studio/agent/cli.mjs inspect '{"project":"dock","pixel":[8,4],"phases":{"tide":[0,8],"watch":[6,8]}}'
```

The reopened stack reads post, lamp, water. The [workflow tests](workflows.test.mjs) also fork, refuse stale edits, undo and restore. Every saved change advances the Studio revision. A drawing carries its own Drawing desk revision. Use the outer handle for Studio calls.

## Use the same operations in another host

Run `node studio/agent/cli.mjs --help` for JSON schemas. Pass a tool name and JSON object, or a dash to read JSON on stdin. The SDK exports `run(tool,args)` and `schemas` from [index.mjs](index.mjs). Register the trusted local stdio server with an absolute checkout path in your MCP client.

```json
{"mcpServers":{"phasepaint":{"command":"node","args":["/projects/dev/phasepaint/studio/agent/mcp.mjs"]}}}
```

MCP names add the prefix `phasepaint_`. Render returns an inline image. In an Apps host the interactive frame offers scrubbing at exact pose and event boundaries, hold, step, play, comparison and pixel selection. **Play** requests one pinned Living source on demand and uses the [same timing as the Player](player.md#timing-and-limits) in the browser. **Step** advances each free clock by one boundary. **Share selection** sends the owners, exact source coordinates, phases, revision, digest and a thumbnail of the paused frame to the conversation. Interactive diagrams use the Drawing desk reader with cue, signal snapshot, component and time controls. Crops and analysis maps display as images. Browser tests use both a mock host and the [local desk](desk.md).

| Operation | Inputs and evidence |
| --- | --- |
| discover | Search description words, IDs and dependencies with query. Filter with compatibleWith. Set scope to examples (default), saved or all. Optional preview frame or loop renders the first match. Supply a card's [reference](library.md#find-and-capture) as material in a useMaterial structure edit with its listed inputs. The cost is one uncompressed RGBA frame. |
| open | Supply project alone to resume. Supply example harbour, station, platform, night-train, last-reach, mail, blank or timing to create. For structural work supply kind painting or diagram and complete validated source under a fresh project name. Creation refuses overwrites. |
| inspect | Use detail focus with a target, clock or pixel selection to see its upstream and downstream dependencies. For paintings give phases as a complete map of named integer fractions and optional pixel [x,y] or pixels for 1–32 positions at once. Owners run front to back with original coordinates and part membership. Set nextChange to true and optionally region [x,y,w,h] or clock to seek the next visible change on each axis independently. For diagrams use cue, ms and a queue snapshot (retries, valid or missing) or a timing state. |
| edit | Submit project, revision, digest, intent, operations and optional protect. Select mode structure for [diagram topology](diagram-structure.md) or [layers and light bindings](lights.md). The response includes a proposal ID, candidate digest and review evidence. Layer IDs protect source fields. Rectangles [x,y,width,height] protect composited pixels across the joint phase grid. Diagram IDs also guard connector descriptions. |
| review | Select a proposal, a numbered before revision, or up to 15 [candidate revisions, proposals or sources](candidates.md). Candidate 0 is the baseline. Set estimate to true for just the grid sizes and work estimates. Optional target isolates a layer and measures its baseline occlusions. Budget 1–16 limits observations. A two-revision painting review includes a comparison sheet at the largest visible change, up to three native crops (maxCrops) and exact stacks of the affected pixels. Each suggestion provides a tool and pinned args. For experimental [repair advice](repair/), include explicit directions for pose layers. Set verifyPlayback to true for [Wasm checks](parity.md) at the supplied phases, distinguishing observations or the origin if no difference was found. Diagram comparison lists affected objects, routes and cues. |
| render | Use frame, ownership, heatmap, sheet, loop or diff for paintings. Supply proposal or before for diff. Optional crop uses native pixels before nearest-neighbour scale. Target isolates a layer. Heatmap counts changes against phase zero. Diff counts changes against the old source. Both aggregate all cells unless phases are supplied. Sheet and loop normally sample the first second at 8 Hz. Aava plays an eight-second visit at 4 Hz. The Last Reach plays three seconds at 8 Hz. Supply 1–64 moments for a custom sequence and delay in milliseconds for a loop. |
| history | List returns versions and proposals. Use detail summary for compact selectors you can pass directly to review. Mutations require the latest revision and digest. Accept or reject by proposal, undo the last revision, restore by to, or branch to destination. Actor defaults to agent. Include reason for the correction record. Use remember or forget to manage the [local library](library.md). |
| export | Default source returns editable JSON. Use material with a target to copy [a layer and its behaviour](library.md) or supply include for [a group of linked diagram items](drawing-material.md). Use player for standalone HTML and living to lower a composition to Living v2. Use format portable for standalone diagram HTML or a native diagnostic pack with exact drivers at 144 Hz, subject to [compiler limits](../../experiments/living/native.mjs). Format corpus includes the whole local project and alternatives. Format bundle transfers the edit history for recovery. |
| generate | The station, platform and night-train recipes use light and flakes. They preserve the brief as provenance. No language model interprets prose. [Plate, lift and translation](inputs.md) import supplied images, isolate exposed paint and stage motion from references. The mask recipe queues a bounded [local worker job](jobs/). |

Pass revision or proposal to inspect, render, review and export a specific version. Proposal responses retain the base digest and identify candidateDigest separately. A SHA-256 digest covers the serialized source, including key order. A stale base requires a new proposal. SQLite serializes writes in `$PHASEPAINT_HOME/studio.sqlite`, defaulting to `~/.phasepaint`. Projects are host-persistent. Use source to start a new project from one revision. Trusted stdio clients can read and modify every project in the directory. Use a separate directory per trust boundary. No HTTP listener or provider credentials are required.

### Find what covers a layer

Use [full-cycle inspection](visibility.md) for a painting target. Studio finds the strongest overlaps, looks for a moment when the same pixel becomes visible and returns the phases, exact owners and a sheet. In an interactive preview, select any painted pixel, choose a layer and use **Find occlusions** to step through the observations.

### Verify the brief

Include [checks](checks.md) in `edit` for claims that must hold before acceptance. A failed check records the actual result alongside the expectation. Reject that proposal and try a fresh one. Another session can repeat the checks after transfer. Send temporary checks to `review` to test the current project or compare alternatives. The [example kit](examples/kit.mjs) uses two visible pixels to select one of sixteen candidate lamps, including a test with clocks deliberately out of step.

### Focus on one change

```sh
node studio/agent/cli.mjs open '{"project":"river","example":"last-reach"}'
node studio/agent/cli.mjs inspect '{"project":"river","detail":"focus","target":"waterline"}'
node studio/agent/cli.mjs review '{"project":"river","estimate":true}'
```

The waterline depends on the lantern, river, shore, heron and current. This [focused inspection](focus.mjs) follows incoming and outgoing dependencies separately. The other pools of light have the same emitter and stay out of this reply. For a clock use `clock` instead of `target`. With only pixels, the visible owners form the roots. Full owner stacks remain available even under foreground paint. For diagrams, use a component or connector as the target. Timing feedback cycles terminate at the first repeated object. A frozen monitor loses its live inputs.

### Compare dense paintings

Use `review` with `estimate:true` to count the joint cells of up to 16 inputs before drawing. The estimate uses the union of each clock's authored boundaries. `withinGridBudget` covers the comparison. `inputs[].bakePixels` estimates separate Wasm work. Actual span counts require compilation. The tool returns oversized cell counts as decimal strings beyond the safe integer range and skips the work estimate above 4,096 cells.

The grid allows 64 million layer-pixel evaluations. A contiguous run of N static layers across F cells costs the canvas area times the smaller of N × F and N + F. For at least four cells, translated poses can use their cropped areas plus one full output plane per cell if that saves work. Articulated parts keep their full per-cell charge. Maps last for one operation. [Parity tests](grid-renderer.test.mjs) check the reference pixels and the work limits. Over-budget comparisons fail before reporting a partial result.

### Recover the whole project

```sh
node studio/agent/cli.mjs export '{"project":"dock","format":"bundle"}' > "$PHASEPAINT_HOME/dock.json"
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs'
import {run} from './studio/agent/index.mjs'
const {bundle}=JSON.parse(readFileSync(process.env.PHASEPAINT_HOME+'/dock.json','utf8'))
console.log(await run('open',{project:'copy',bundle}))
JS
```

Transfer the JSON file as private data. Preserve key order. Import into an unused name. Studio verifies the checksum and replays proposals with their original base digests, protections, approvals, rejections and restores. Evidence is rendered again from operations. Pending proposal IDs remain usable in the copy. A stale proposal stays stale. Neither checksum nor actor field authenticates an artist. The local bundle reader bounds transfers to 4,096 history records, 64 MiB of body and expanded source each and 512 million estimated painting layer-pixel evaluations across proposals. It rejects the entire import on failure.

### Direct a diagram and create a painting

![Train crossing a snowy platform](examples/night.webp)

[Inspect the retry view](examples/mail.png)

```sh
node studio/agent/cli.mjs open '{"project":"mail","example":"mail"}'
node studio/agent/cli.mjs render '{"project":"mail","cue":"retry","snapshot":"retries"}' --binary > "$PHASEPAINT_HOME/mail.png"
node studio/agent/cli.mjs generate '{"project":"night","recipe":"station","brief":"Last train through snow","flakes":15,"light":"#ffd08a"}'
node studio/agent/cli.mjs render '{"project":"night","mode":"loop","scale":5}' --binary > "$PHASEPAINT_HOME/night.webp"
node studio/agent/cli.mjs export '{"project":"night","format":"portable"}' --binary > "$PHASEPAINT_HOME/night.pack"
```

For mail submit operations `[{"id":"worker","set":{"text":"Sorter"}}]` and protect `["inbox"]`. Review three views and four updated links. Protecting the take link instead should reject the edit. The proposal vocabulary excludes geometry, topology and bindings. Use [structure mode](diagram-structure.md) for those changes. For night, hold weather at [1,8] and compare train at [0,8] and [4,8]. The passing event starts at the latter. The window reflections are fixed paint. The moving beam follows train.


For local mask generation see [providers](providers.md) and the [worker protocol](jobs/). With Node on PATH and Studio's Python dependencies, run `python3 -m unittest studio.agent.test_phasepaint studio.agent.test_backing studio.agent.test_providers studio.agent.jobs.test_worker`.
