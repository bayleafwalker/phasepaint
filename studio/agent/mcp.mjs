#!/usr/bin/env node
// Trusted local stdio only. Project access and mutation stay in the shared SDK.
import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { run, schemas } from './index.mjs'
import {focus} from './focus.mjs'
import {browserCode} from './browser-code.mjs'
import {summarizeHistory} from './candidates.mjs'
import { timingRuntime } from './timing.mjs'
import { drawScene, validateDrawing } from '../../experiments/materials/studio/reader.mjs'
import { queueSnapshot } from '../../experiments/materials/studio/present.mjs'

const preview = {
  uri: 'ui://phasepaint/preview.html', name: 'Phasepaint Studio',
  mimeType: 'text/html;profile=mcp-app'
}
const descriptions = {
  discover: 'Find materials and executable examples. Pass a card’s reference as material in a useMaterial structure edit with its listed inputs. Use query with the card key and preview frame to see it.',
  open: 'Create or resume an editable Phasepaint project.',
  inspect: 'Inspect dependencies and ownership. Use detail focus with a target, clock or pixel selection for its causes and effects. Supply up to 32 positions in pixels for hidden paint. For a layer target, over full-cycle reports occluders and shows 1–4 exact views.',
  edit: 'Stage changes against a source revision and digest. Optional checks specify expected drivers, owners, lights, events, signals or objects. Failed proposals remain reviewable.',
  render: 'View a project or proposal. Use frame for interactive inspection.',
  review: 'Compare up to 15 paintings at distinguishing phases. Candidates accept same-project revision or proposal handles from history, or source objects. Supply checks to find matching candidates. Set estimate to count cells without drawing. Optional directions enable experimental pose repair suggestions.',
  history: 'Inspect history. Use detail summary for compact views to pass to review. Decide on a proposal, restore a revision or remember a named material locally.',
  export: 'Retrieve source, a player, a replayable project bundle or an editable material. For a drawing target, include can name up to 31 more items in one view.',
  generate: 'Create a painting from a brief and recipe, import an opaque PNG (plate), or propose a change to a revision. Translation fits PNG observations at independent phases, optionally using a selection in the first frame. Follow next to disambiguate. Lift returns a white-on-black missing paint mask. Repeat with lift.png and lift.requestDigest. Mask queues a local job.'
}
const tools = Object.entries(schemas).map(([key, inputSchema]) => ({
  name: 'phasepaint_' + key, description: descriptions[key], inputSchema,
  ...(key === 'render' && { _meta: { ui: { resourceUri: preview.uri } } })
}))
const versions = ['2025-11-25', '2025-06-18', '2025-03-26']
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)

// The HTML contains only trusted reader functions. Authored content crosses
// the sandbox boundary as data, never as part of this script.
let previewReader
async function previewResource() {
  const [html,reader]=await Promise.all([readFile(new URL('preview.html', import.meta.url), 'utf8'),
    previewReader??=browserCode('preview-motion.mjs','livingPreview')])
  return html.replace('/* Drawing desk */', () => [validateDrawing, drawScene, queueSnapshot].join('\n'))
    .replace('/* Timing model */', () => String(timingRuntime))
    .replace('/* Living preview */', () => reader)
}

function textFallback(data,args) {
  const text = JSON.stringify(data)
  if (text.length <= 16384) return text
  if(Array.isArray(data.materials)) {
    const report={total:data.materials.length,materials:[],generators:data.generators,targets:data.targets,
      message:'Narrow the search with query or compatibleWith. Full entries are in structuredContent.'}
    for (const {key,id,kind,description,capabilities,open,capture,reference,inputs,ports,signals,signalOptions,members,rect,sourceDigest} of data.materials) {
      report.materials.push({key,id,kind,description,capabilities,open,capture,reference,inputs,ports,signals,signalOptions,members,rect,sourceDigest})
      if(JSON.stringify(report).length>16384) { report.materials.pop(); break }
    }
    return JSON.stringify(report)
  }
  if(data.inspection?.coverage) {
    const {project,revision,proposal,digest,candidateDigest}=data
    const {target,frames,visibleFrames,emptyFrames,fullyCoveredFrames,views}=data.inspection.coverage
    const summary={project,revision,proposal,digest,candidateDigest,target,frames,visibleFrames,
      emptyFrames,fullyCoveredFrames,message:'Full occlusion data in structuredContent.'}
    const first=JSON.stringify({...summary,firstView:views[0]})
    return first.length<=16384?first:JSON.stringify(summary)
  }
  if(data.inspection&&!data.inspection.roots&&(args.target||data.kind==='painting'&&
      (args.pixel||args.pixels||data.inspection.clocks?.some(c=>c.id===args.clock)))) {
    const inspection=focus(data.inspection,args)
    const concise=JSON.stringify({...data,inspection,message:'Focused view. Full result in structuredContent.'})
    if(concise.length<=16384) return concise
  }
  const { project, revision, digest, candidateDigest, proposal, kind, mimeType } = data
  if(data.status==='fit') {
    const layers=data.operations.map(op=>op.layer.id)
    return JSON.stringify({project,revision,digest,candidateDigest,proposal,kind,status:data.status,
      layers,clock:data.operations.at(-1).layer.clock,checksPassed:data.evidence.verification?.ok,
      message:'Staged for review. Full receipt and operations in structuredContent.'})
  }
  if(data.versions&&data.proposals&&data.kind&&args.format!=='corpus') {
    const log=args.detail==='summary'?data:summarizeHistory(data)
    const summary={project,revision,digest,kind,total:log.proposals.length,
      message:'Recent proposals. Full history is in structuredContent.',proposals:[]}
    for(let i=log.proposals.length-1;i>=0;i--) {
      const {view,intent,decision,verified}=log.proposals[i]
      summary.proposals.unshift({view,intent:intent.slice(0,240),decision:decision?.action??null,verified})
      if(JSON.stringify(summary).length>16384) { summary.proposals.shift(); break }
    }
    return JSON.stringify(summary)
  }
  if(data.candidateViews&&data.review) {
    const {observations,matchingCandidates,groups,frames}=data.review
    const summary={project,revision,digest,kind,frames,matchingCandidates,groups,candidateViews:data.candidateViews,
      message:'Full comparisons are in structuredContent.',observations:[]}
    for(const entry of observations) {
      summary.observations.push(entry.phases)
      if(JSON.stringify(summary).length>16384) { summary.observations.pop(); break }
    }
    return JSON.stringify(summary)
  }
  const verification=data.review?.verification??data.evidence?.verification
  if(verification) {
    const failed=verification.checks.filter(c=>!c.ok)
    const summary={project,revision,digest,candidateDigest,proposal,kind,
      passed:verification.checks.length-failed.length,failed:failed.length,
      matchingCandidates:data.review?.matchingCandidates,
      message:'Full observations are in structuredContent.'}
    const index=verification.checks.indexOf(failed[0])
    const first=JSON.stringify({...summary,firstFailure:failed[0],view:data.checkViews?.[index],
      checkImage:data.checkImage})
    return first.length<=16384?first:JSON.stringify(summary)
  }
  return JSON.stringify({ project, revision, digest, candidateDigest, proposal, kind, mimeType,
    message: 'Full result available in structuredContent.', fields: Object.keys(data) })
}

export async function dispatch({ method, params = {} }, execute = run) {
  if (!object(params)) return failure(-32602, 'Expected object parameters')
  switch (method) {
    case 'initialize':
      return { result: {
        protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'phasepaint-studio', version: '1.0.0' }
      } }
    case 'ping': return { result: {} }
    case 'resources/list': return { result: { resources: [preview] } }
    case 'resources/templates/list': return { result: { resourceTemplates: [] } }
    case 'resources/read': {
      if (typeof params.uri !== 'string') return failure(-32602, 'Expected resource URI')
      if (params.uri !== preview.uri) return failure(-32002, 'Unknown resource')
      const text = await previewResource()
      return { result: { contents: [{ ...preview, text }] } }
    }
    case 'tools/list': return { result: { tools } }
    case 'tools/call': {
      const { name, arguments: args = {} } = params
      if (!tools.some(tool => tool.name === name) || !object(args))
        return failure(-32602, 'Expected a listed tool name and object arguments')
      try {
        const { image, ...structuredContent } = await execute(name.slice('phasepaint_'.length), args)
        if (image?.legend) structuredContent.legend = image.legend
        if (image?.moments) structuredContent.playback = {moments:image.moments,delay:image.delay}
        const content = [{ type: 'text', text: textFallback(structuredContent,args) }]
        if (image) content.push({ type: 'image', data: image.data, mimeType: image.mimeType })
        const result = { content, structuredContent }
        if (name === 'phasepaint_render') {
          const { phases, mode, proposal, crop, target, scale, cue, snapshot, ms, before, state } = args
          result._meta = { preview: { phases, mode, proposal, crop, target, scale, cue, snapshot, ms, before, state } }
          if (structuredContent.kind === 'diagram') {
            const { project, revision, digest, candidateDigest } = structuredContent
            const pinned = await execute('export', { project, revision, ...(proposal && {proposal}) })
            if (pinned.digest !== digest || pinned.candidateDigest !== candidateDigest)
              throw Error('Drawing changed during preview. Render again.')
            result._meta.drawing = pinned.source
          }
        }
        return { result }
      } catch (error) {
        return { result: { isError: true, content: [{ type: 'text', text: error.message }] } }
      }
    }
    default: return failure(-32601, 'Method not found')
  }
}

function failure(code, message) {
  return { error: { code, message } }
}

export async function reply(line, execute = run) {
  let request
  const envelope = { jsonrpc: '2.0', id: null }
  try { request = JSON.parse(line) }
  catch { return { ...envelope, ...failure(-32700, 'Invalid JSON') } }
  if (!object(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string' ||
      ('id' in request && !(typeof request.id === 'string' || Number.isSafeInteger(request.id))))
    return { ...envelope, ...failure(-32600, 'Invalid request') }
  // Notifications never invoke tools or receive a response, even on errors.
  if (!('id' in request)) return
  envelope.id = request.id
  if ('result' in request || 'error' in request || request.method.startsWith('notifications/'))
    return { ...envelope, ...failure(-32600, 'Invalid request') }
  try { return { ...envelope, ...await dispatch(request, execute) } }
  catch { return { ...envelope, ...failure(-32603, 'Internal error') } }
}

if (import.meta.main) for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const response = await reply(line)
  if (response && !process.stdout.write(JSON.stringify(response) + '\n')) await once(process.stdout, 'drain')
}
