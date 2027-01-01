# Follow the light

In the [station recipe](materials.mjs) a warm streak of paint remains on the snow with the window dark. Find its owner, test whether the window affects it and turn that independent mark into a reflection. The rendered result can then travel as ordinary Living v2. Keep the Studio source for future edits to the relationship.

## Diagnose and repair a stubborn highlight

Run in a Phasepaint checkout with the [local prerequisites](README.md). The example records two synthetic decisions in a new project.

```sh
export PHASEPAINT_HOME=$(mktemp -d)
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import {run} from './studio/agent/index.mjs'

const project='windows'
let current=await run('generate',{project,recipe:'station',brief:'A closed waiting room',flakes:0})
const base=()=>({project,revision:current.revision,digest:current.digest})
const apply=async p=>{current=await run('history',{...base(),action:'accept',proposal:p.proposal,actor:'synthetic'})}
const at={project,phases:{train:[0,1],weather:[5,8]},target:'window-14',pixel:[14,34]}
const off=await run('edit',{...base(),intent:'Switch off the light',mode:'structure',
  operations:[{op:'bindLight',id:'window-14',intensity:0,unlit:'#352c40'}]})
await apply(off)
const before=(await run('inspect',at)).inspection
assert.equal(before.visible,'reflection-14')
assert.equal(before.lightTest.changed,false)
assert.equal(before.lightTest.reason,'outside-footprint')
console.log(before.owners[0].sources,before.lightTest)
const repair=await run('edit',{...base(),intent:'Bind the glint to the waiting room',
  mode:'structure',protect:['roof','near-rail','window-14'],
  operations:[{op:'bindReflection',id:'reflection-14',source:'window-14',receiver:'ground',
    attenuation:0.65,occludedBy:['carriage']}]})
const after=(await run('inspect',{...at,proposal:repair.proposal})).inspection
assert.equal(after.visible,'ground')
assert.equal(after.lightTest.changed,true)
assert.equal(after.lightTest.contributor,'reflection-14')
const proof=await run('review',{project,proposal:repair.proposal,verifyPlayback:true})
assert.ok(proof.playback.ok&&proof.beforePlayback.ok)
console.log(proof.impact,proof.review.comparisons)
await apply(repair)
console.log(await run('open',{project}))
JS
```

`lightTest` renders the pixel twice under the same phase vector, with the selected light at intensity zero and one. Use `target` to test a covered light. Supply `pixels:[[x,y],…]` for up to 32 simultaneous measurements. Every point keeps its own source coordinates, visible layer and causal result.

| `lightTest.reason` | What the full-power stack shows |
| --- | --- |
| `responds` | Switching the light changes RGBA. `contributor` names the top linked layer. |
| `covered` | `coveredBy` lists the actual paint in front of the contributor, nearest the viewer first. |
| `outside-footprint` | No active layer controlled by this light reaches this point. Check `owners` for independent paint and the target's attenuation for disabled effects. |
| `same-colour` | A linked layer is on top but both interventions yield identical bytes. |

These are local observations at the selected phases. An extinguished light can still have a contributor in the full-power test. Its footprint may be absent from the current `owners` stack.

## Author a material

For an existing light or reflection, [export a material and rebind it](library.md) with `useMaterial`. The transferred shape can be placed on a different surface.

Use these operations in an `edit` batch with `mode:"structure"`. Define an additional layer with `addLayer` and a valid Living layer. The optional `before` field names a layer that should appear in front of it. Remove a layer by ID with `removeLayer`. The final source must validate.

| Relationship | Authoring rule |
| --- | --- |
| Light | `bindLight` names a plate, mask or moving pose. Its original colour is the fully lit colour. Supply `unlit` as #RRGGBB and `intensity` from zero to one. |
| Reflection | `bindReflection` names a static plate or mask for its footprint. Supply `source` as a bound light ID, `receiver` as an independent background plate or mask and `attenuation` from zero to one. |
| Projection | The default `mirror` inverts vertical source movement. Use `spill` for light moving with the source. Horizontal movement follows the light in both modes. The source position at binding fixes the initial anchor. |
| Occlusion | Optional `occludedBy` lists foreground layer IDs. Studio checks their order. The renderer determines actual coverage from every foreground layer. Solo review counts real occluders. |
| Distortion | Optional `distortion` supplies `clock` and an integer offset `path`. For a moving emitter these must share its clock and path length. A static emitter can use a separate clock. |
| Release | `unbind` removes the relationship and reveals the authored layer again. Remove dependent bindings in the same batch before retiring a source. |

After binding, use ordinary `set` edits on the light's `intensity`, `color` or `unlit`, or on the reflection's `attenuation`, `distortion`, `rect` and existing `coverage`. Set `distortion` to null to remove it. Direct reflection colour edits are refused. A protected layer cannot change indirectly through a light. Rectangular protections check the actual composite at every joint state.

This is a deliberately bounded lighting model. The projected colour mixes receiver and lit colour in linear light with weight `intensity × attenuation`. Zero weight removes the projection at playback. Every pose must fit the receiving surface even when the light is off. A receiver mask must cover every painted pixel of the footprint. The original art, masks and controls stay in `phasepaint.composition/1`. The `living` export resolves them to ordinary layers for other Living tools. A `player` export includes a self-contained HTML reader.

## Inspect the result

![Before and after dimming the windows, with native crops of reflected light on snow](examples/aava-review.png)

The three crops show the effect of dimming one material in [Aava](night-train.md). The left and right window highlights change with the waiting room. The approaching train has its own light, so both of its pools remain independent. Check `changedBindings` even when `changedFrames` is zero. A fully lit emitter can acquire a new control without changing the displayed frame.
