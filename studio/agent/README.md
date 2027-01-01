# Studio for agents

[Review desk](desk.md) · [Python SDK](python.md) · [Track and evaluation](TRACK.md) · [Living scene contract](../../experiments/living/) · [Drawing desk](../../experiments/materials/studio/) · [Missing paint](backing.md)

Use Node 24, run `npm ci` in the repository root and install Chromium with `npx playwright install chromium` or set `CHROME` to an installed executable. Chromium is used for diagram previews and browser tests. Run `npm run test:agent`. The [Python backing adapter](backing.md) has its own optional dependencies.

To direct a work in the browser, create or open a project with the CLI or SDK, then run `node studio/agent/http.mjs PROJECT edit` in an interactive terminal. Use the private link locally. [The desk](desk.md) shares pending work with SDK and MCP clients in the same project directory.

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
  protect:['water','post',[8,0,1,12]]})
const {review,image,playback}=await run('review',{project,proposal,verifyPlayback:true})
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

MCP names add the prefix `phasepaint_`. Render returns an inline image. In an Apps host the interactive frame offers scrubbing at exact pose and event boundaries, hold, play, comparison and pixel selection. Share selection sends the owners, exact source coordinates, phases, revision, digest and thumbnail to the conversation. The play button steps through remote calls at inspection speed. Use the WebP for timed review. Interactive diagrams use the Drawing desk reader with cue, signal snapshot, component and time controls. Crops and analysis maps display as images. Browser tests use both a mock host and the [local desk](desk.md).

| Operation | Inputs and evidence |
| --- | --- |
| discover | Search description words, IDs and dependencies with query. Filter with compatibleWith. Optional preview frame or loop renders the first matching example. The cost is one uncompressed RGBA frame. |
| open | Supply project alone to resume. Supply example harbour, station, mail or blank to create. For structural work supply kind painting or diagram and complete validated source under a fresh project name. Creation refuses overwrites. |
| inspect | For paintings give phases as a complete map of named integer fractions and optional pixel [x,y]. Owners run front to back with original coordinates and part membership. Set nextChange to true and optionally region [x,y,w,h] or clock to seek the next visible change on each axis independently. For diagrams use cue, ms and snapshot retries, valid or missing. |
| edit | Submit project, revision, digest, intent, operations and optional protect. Select mode structure for [diagram topology and signal bindings](diagram-structure.md). The response includes a proposal ID, candidate digest and review evidence. Layer IDs protect source fields. Rectangles [x,y,width,height] protect composited pixels across the joint phase grid. Diagram IDs also guard connector descriptions. |
| review | Select a proposal, a numbered before revision, or up to 15 candidate source objects. Candidate 0 is the baseline. Optional target isolates a layer and measures its baseline occlusions. Budget 1–16 limits observations. A two-revision painting review includes a comparison sheet at the largest visible change, up to three native crops (maxCrops) and suggested inspections. Set verifyPlayback to true for [Wasm checks](parity.md) at the supplied phases, distinguishing observations or the origin if no difference was found. Diagram comparison lists affected objects, routes and cues. |
| render | Use frame, ownership, heatmap, sheet, loop or diff for paintings. Supply proposal or before for diff. Optional crop uses native pixels before nearest-neighbour scale. Target isolates a layer. Heatmap counts changes against phase zero. Diff counts changes against the old source. Both aggregate all cells unless phases are supplied. Sheet and loop sample the first second at 8 Hz with host defaults. |
| history | List returns versions and proposals. Mutations require the latest revision and digest. Accept or reject by proposal, undo the last revision, restore by to, or branch to destination. Actor defaults to agent. Include reason for the correction record. |
| export | Default source returns editable JSON. Use format portable for standalone diagram HTML or a native diagnostic pack with exact drivers at 144 Hz, subject to [compiler limits](../../experiments/living/native.mjs). Format corpus includes the whole local project and alternatives. Format bundle transfers the edit history for recovery. |
| generate | The station recipe uses light and flakes. It preserves the brief as provenance. No language model interprets prose. |

Pass revision or proposal to inspect, render, review and export a specific version. Proposal responses retain the base digest and identify candidateDigest separately. A SHA-256 digest covers the serialized source, including key order. A stale base requires a new proposal. SQLite serializes writes in `$PHASEPAINT_HOME/studio.sqlite`, defaulting to `~/.phasepaint`. Projects are host-persistent. Use source to start a new project from one revision. Trusted stdio clients can read and modify every project in the directory. Use a separate directory per trust boundary. No HTTP listener or provider credentials are required.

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


For local mask generation see [providers](providers.md). With Node on PATH and Studio's Python dependencies, run `python3 -m unittest studio.agent.test_phasepaint studio.agent.test_backing studio.agent.test_providers`.
