#!/usr/bin/env node
// Trusted local stdio only. Project access and mutation stay in the shared SDK.
import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { run, schemas } from './index.mjs'

const preview = {
  uri: 'ui://phasepaint/preview.html', name: 'Phasepaint Studio',
  mimeType: 'text/html;profile=mcp-app'
}
const descriptions = {
  discover: 'Find Phasepaint materials and executable examples.',
  open: 'Create or resume an editable Phasepaint project.',
  inspect: 'Inspect dependencies and ownership at a phase vector.',
  edit: 'Stage a batch of edits against a specific source revision.',
  render: 'View a project or proposal. Use frame for interactive inspection.',
  review: 'Compare candidates and select distinguishing observations.',
  history: 'Inspect history, accept a proposal or restore a revision.',
  export: 'Retrieve a portable editable project.',
  generate: 'Instantiate the station recipe with explicit parameters and retain its brief.'
}
const tools = Object.entries(schemas).map(([key, inputSchema]) => ({
  name: 'phasepaint_' + key, description: descriptions[key], inputSchema,
  ...(key === 'render' && { _meta: { ui: { resourceUri: preview.uri } } })
}))
const versions = ['2025-11-25', '2025-06-18', '2025-03-26']
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)

async function dispatch({ method, params = {} }) {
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
      if (params.uri !== preview.uri) return failure(-32002, 'Unknown resource')
      const text = await readFile(new URL('preview.html', import.meta.url), 'utf8')
      return { result: { contents: [{ ...preview, text }] } }
    }
    case 'tools/list': return { result: { tools } }
    case 'tools/call': {
      const { name, arguments: args = {} } = params
      if (!tools.some(tool => tool.name === name) || !object(args))
        return failure(-32602, 'Expected a listed tool name and object arguments')
      try {
        const { image, ...structuredContent } = await run(name.slice('phasepaint_'.length), args)
        if (image?.legend) structuredContent.legend = image.legend
        const content = [{ type: 'text', text: JSON.stringify(structuredContent) }]
        if (image) content.push({ type: 'image', data: image.data, mimeType: image.mimeType })
        const result = { content, structuredContent }
        if (name === 'phasepaint_render') {
          const { phases, mode, proposal, crop, target } = args
          result._meta = { preview: { phases, mode, proposal, crop, target } }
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

async function reply(line) {
  let request
  const envelope = { jsonrpc: '2.0', id: null }
  try { request = JSON.parse(line) }
  catch { return { ...envelope, ...failure(-32700, 'Invalid JSON') } }
  if (!object(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string' ||
      ('id' in request && !(typeof request.id === 'string' || Number.isSafeInteger(request.id))))
    return { ...envelope, ...failure(-32600, 'Invalid request') }
  // Notifications cannot cause edits.
  if (!('id' in request)) return
  envelope.id = request.id
  try { return { ...envelope, ...await dispatch(request) } }
  catch { return { ...envelope, ...failure(-32603, 'Internal error') } }
}

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const response = await reply(line)
  if (response && !process.stdout.write(JSON.stringify(response) + '\n')) await once(process.stdout, 'drain')
}
