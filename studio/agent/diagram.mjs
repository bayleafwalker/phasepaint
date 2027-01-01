// The Drawing desk owns the format, edit vocabulary, rendering and reader.
import * as timing from './timing.mjs';
import {placeDrawing} from './drawing-material.mjs';
import { isDeepStrictEqual as same } from 'node:util';
import { example as mail } from '../../experiments/materials/studio/example.mjs';
import { activeItems, allItems, bounds, deleteItem, move, previewEdits } from '../../experiments/materials/studio/document.mjs';
import { drawScene, validateDrawing } from '../../experiments/materials/studio/reader.mjs';
import { exportReader, queueSnapshot } from '../../experiments/materials/studio/present.mjs';

export const example = () => structuredClone(mail);
const isTiming = source => source?.format === 'phasepaint.timing/1';
export const validate = source => isTiming(source) ? timing.validate(source) : validateDrawing(source);

function view(source, { cue = source.cues[0].id, ms = 620, snapshot = 'retries', state } = {}) {
  if (state !== undefined) throw Error('State requires a timing diagram');
  if (!source.cues.some(c => c.id === cue)) throw Error('Unknown cue');
  if (!Number.isFinite(ms)) throw Error('Expected a time in milliseconds');
  return { cue, ms, sample: queueSnapshot(snapshot) };
}

function route(link, byId) {
  const endpoints = [link.from, link.to];
  if (link.reverse) endpoints.reverse();
  return endpoints.map(id => byId.get(id).text || id).join(' → ');
}

// Report each shared object once, including dependencies in inactive overlays.
export function inspect(source, options) {
  if (isTiming(source)) return timing.inspect(source, options);
  const drawing = validate(structuredClone(source));
  const { cue, ms, sample } = view(drawing, options);
  const items = allItems(drawing);
  const byId = new Map(items.map(item => [item.id, item]));
  return {
    id: drawing.id, title: drawing.title, revision: drawing.revision, cue, ms, snapshot: sample.id,
    cues: drawing.cues.map(({ id, title, caption }) => ({
      id, title, caption, visible: activeItems(drawing, id).map(item => item.id),
    })),
    objects: items.map(item => {
      if (item.type === 'link') return {
        ...item, description: route(item, byId),
        turn: item.moving === false ? null : ((ms % item.period + item.period) % item.period) / item.period,
      };
      if (item.binding) return { ...item, value: sample.signals?.[item.binding.signal].value ?? null };
      return item;
    }),
  };
}

export function blank() {
  return {
    format: 'phasepaint.drawing/1', id: 'blank', title: 'Untitled', revision: 1, items: [],
    cues: [{ id: 'start', title: 'Start', caption: '', items: [] }],
  };
}

const string = { type: 'string' };
function operation(op, fields, local = true) {
  return {
    type: 'object', additionalProperties: false, required: ['op', ...Object.keys(fields)],
    properties: { op: { enum: [op] }, ...fields, ...(local && { cue: string }) },
  };
}

const names = { type: 'object', additionalProperties: string };
const place = operation('useMaterial', { material: { type:'object' }, ids: names });
Object.assign(place.properties, {
  ports: names, signals: names, at: { type:'array', items:{type:'number'}, minItems:2, maxItems:2 },
});
export const operationSchemas = [
  place,
  operation('add', { item: { type: 'object' } }),
  operation('remove', { id: string }),
  operation('move', { id: string, x: { type: 'number' }, y: { type: 'number' } }),
  operation('order', { id: string, index: { type: 'integer' } }),
  operation('rebind', { id: string, from: string, to: string }),
  operation('rebind', { id: string, binding: { oneOf: [{ type: 'object' }, { enum: [null] }] } }),
  operation('addCue', { id: string, title: string, caption: string }, false),
  operation('retitleCue', { id: string, title: string, caption: string }, false),
  operation('removeCue', { id: string }, false),
];

// Compare by stable ID across all cues. A connector inherits its endpoints'
// geometry and accessible names, even if its own authored fields are unchanged.
function describe(drawing) {
  const items = new Map(allItems(drawing).map(item => [item.id, item]));
  const result = new Map();
  for (const scope of [drawing, ...drawing.cues]) {
    for (const item of scope.items) {
      const record = { item, scope: scope === drawing ? null : scope.id };
      if (item.type === 'link') {
        record.description = route(item, items);
        record.endpoints = [item.from, item.to].map(id => {
          const { type, x, y, w, h } = items.get(id);
          return [type, x, y, w, h];
        });
      }
      result.set(item.id, record);
    }
  }
  return result;
}

export function compare(before, after, options = {}) {
  if (isTiming(before) || isTiming(after)) return timing.compare(before, after, options);
  validate(before);
  validate(after);
  if (before.id !== after.id) throw Error('Expected revisions of the same drawing');
  // A selected cue may exist on only one side of an addition or removal.
  view(after.cues.some(c => c.id === options.cue) ? after : before, options);
  const a = describe(before), b = describe(after);
  const ids = [...new Set([...a.keys(), ...b.keys()])];
  // Compare only surviving pairs. Deleting the first item does not reorder
  // every item behind it, and swapping two items affects both of them.
  const rank = new Map([...b.keys()].map((id, i) => [id, i]));
  const reordered = new Set();
  for (const scope of [before, ...before.cues]) {
    const common = scope.items.filter(({ id }) => a.get(id).scope === b.get(id)?.scope);
    for (const [i, { id }] of common.entries()) for (let j = 0; j < i; j++) {
      if (rank.get(id) < rank.get(common[j].id)) reordered.add(id).add(common[j].id);
    }
  }
  const changed = ids.filter(id => reordered.has(id) || !same(a.get(id), b.get(id)));
  const routes = changed.filter(id => a.get(id)?.description || b.get(id)?.description)
    .map(id => ({ id, before: a.get(id)?.description ?? null, after: b.get(id)?.description ?? null }));
  const cueIds = new Set([...before.cues, ...after.cues].map(c => c.id));
  const cues = [...cueIds].filter(id => {
    const left = before.cues.find(c => c.id === id), right = after.cues.find(c => c.id === id);
    return before.title !== after.title || !same(left, right) ||
      before.cues.indexOf(left) !== after.cues.indexOf(right) ||
      activeItems(after, id).some(item => changed.includes(item.id));
  });
  return { changed, cues, routes, reordered: [...reordered],
    added: ids.filter(id => !a.has(id)), removed: ids.filter(id => !b.has(id)) };
}

function applyStructure(drawing, change, selected) {
  if (!change || typeof change !== 'object' || Array.isArray(change) ||
      !operationSchemas.some(({ properties, required }) =>
        properties.op.enum[0] === change.op && required.every(key => Object.hasOwn(change, key)) &&
        Object.keys(change).every(key => Object.hasOwn(properties, key)))) {
    throw Error('Invalid structural operation');
  }
  const { op, id, cue, title, caption } = change;
  if ((!['add','useMaterial'].includes(op) && typeof id !== 'string') || (Object.hasOwn(change, 'cue') && typeof cue !== 'string'))
    throw Error('Expected item and cue identifiers');
  const local = op.endsWith('Cue') ? id : cue;
  if (selected !== undefined && local !== undefined && selected !== local) throw Error('Outside selected cue');
  if (op === 'addCue') {
    drawing.cues.push({ id, title, caption, items: [] });
    return;
  }
  const scope = local === undefined ? drawing : drawing.cues.find(c => c.id === local);
  if (!scope) throw Error('Unknown cue');
  if (op === 'useMaterial') {
    scope.items.push(...placeDrawing(change));
    return;
  }
  if (op === 'removeCue') {
    if (scope.items.some(o => o.locked)) throw Error('Cue contains a locked object');
    drawing.cues.splice(drawing.cues.indexOf(scope), 1);
    return;
  }
  if (op === 'retitleCue') {
    scope.title = title;
    scope.caption = caption;
    return;
  }
  if (op === 'add') {
    scope.items.push(structuredClone(change.item));
    return;
  }
  const item = scope.items.find(o => o.id === id);
  if (!item) throw Error('Missing or out-of-scope item');
  if (item.locked) throw Error(id + ' is locked');
  if (op === 'remove') {
    deleteItem(drawing, id);
  } else if (op === 'order') {
    if (!Number.isInteger(change.index) || change.index < 0 || change.index >= scope.items.length)
      throw Error('Invalid order index');
    scope.items.splice(scope.items.indexOf(item), 1);
    scope.items.splice(change.index, 0, item);
  } else if (op === 'move') {
    if (item.type === 'link') throw Error('Move the endpoints or rebind the connector');
    const { x, y, w, h } = bounds(item);
    if (!Number.isFinite(change.x) || !Number.isFinite(change.y) ||
        change.x < 0 || change.y < 0 || change.x + w > 960 || change.y + h > 540)
      throw Error('Object lies outside the page');
    move(item, change.x - x, change.y - y);
  } else if (Object.hasOwn(change, 'binding')) {
    if (!['box', 'ellipse', 'text'].includes(item.type)) throw Error('Expected a label for a signal binding');
    if (change.binding === null) delete item.binding;
    else item.binding = structuredClone(change.binding);
  } else {
    if (item.type !== 'link') throw Error('Expected a connector');
    item.from = change.from;
    item.to = change.to;
  }
}

function structuralEdit(source, operations, protect, options) {
  if (!Array.isArray(operations) || !operations.length || operations.length > 32)
    throw Error('A structural proposal needs 1–32 operations');
  if (!Array.isArray(protect)) throw Error('Expected an array of protected IDs');
  const candidate = structuredClone(source);
  const original = allItems(source);
  let count = 0;
  for (const op of operations) {
    count += op?.op === 'useMaterial' ? (op.material?.items?.length ?? 1) : 1;
    if (count > 32) throw Error('A structural proposal may place at most 32 items and operations');
    applyStructure(candidate, op, options.cue);
    validate(candidate);
  }
  if (same(source, candidate)) throw Error('The proposal changes nothing');
  const { changed, cues } = compare(source, candidate, options);
  for (const item of original) {
    if (item.locked && changed.includes(item.id)) throw Error(item.id + ' is locked');
  }
  for (const id of protect) {
    const cue = source.cues.some(c => c.id === id);
    if (!cue && !original.some(o => o.id === id)) throw Error('Unknown protected object: ' + id);
    if ((cue ? cues : changed).includes(id)) throw Error('Changed protected object: ' + id);
  }
  candidate.revision++;
  return validate(candidate);
}

export function edit(source, operations, protect = [], options) {
  if (isTiming(source)) return timing.edit(source, operations, protect, options);
  validate(source);
  const { cue } = view(source, options);
  if (options?.mode === 'structure') return structuralEdit(source, operations, protect, options);
  if (options?.mode !== undefined && options.mode !== 'restricted') throw Error('Unknown diagram edit mode');
  const { candidate, changes } = previewEdits(source, cue, {
    drawing: source.id, revision: source.revision, edits: operations,
  });
  if (!Array.isArray(protect)) throw Error('Expected an array of protected IDs');
  const before = new Map(allItems(source).map(item => [item.id, item]));
  const after = new Map(allItems(candidate).map(item => [item.id, item]));
  for (const id of protect) {
    const item = before.get(id);
    if (!item) throw Error('Unknown protected object: ' + id);
    if (changes.some(change => change.id === id) ||
        (item.type === 'link' && route(item, before) !== route(item, after))) {
      throw Error('Changed protected object: ' + id);
    }
  }
  return candidate;
}

export function portable(source, options) {
  if (isTiming(source)) return timing.portable(source, options);
  const { cue, sample } = view(validate(source), options);
  return exportReader(source, cue, sample.id);
}

export async function render(source, options) {
  const model = isTiming(source);
  const { cue, ms, sample, state } = model ? timing.inspect(source, options) : view(validate(source), options);
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    // As in exportReader, only the two trusted functions become script.
    // Send all authored data separately via Playwright's structured arguments.
    const content = model ? String(timing.timingRuntime) : [validateDrawing, drawScene].join('\n');
    await page.addScriptTag({ content });
    await page.evaluate(({ source, cue, ms, signals, state }) => {
      document.body.style.margin = '0';
      if (state) window.timingRuntime().draw(document.body, source, { cue, ms, state });
      else window.drawScene(document.body, source, cue, ms, signals);
    }, { source, cue, ms, signals: sample?.signals, state });
    const png = await page.screenshot();
    return { mimeType: 'image/png', data: png.toString('base64') };
  } finally {
    await browser.close();
  }
}
