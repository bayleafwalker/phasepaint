// The Drawing desk owns the format, edit vocabulary, rendering and reader.
import { example as mail } from '../../experiments/materials/studio/example.mjs';
import { activeItems, allItems, previewEdits } from '../../experiments/materials/studio/document.mjs';
import { drawScene, validateDrawing } from '../../experiments/materials/studio/reader.mjs';
import { exportReader, queueSnapshot } from '../../experiments/materials/studio/present.mjs';

export const example = () => structuredClone(mail);
export const validate = validateDrawing;

function view(source, { cue = source.cues[0].id, ms = 620, snapshot = 'retries' } = {}) {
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

export function edit(source, operations, protect = [], options) {
  validate(source);
  const { cue } = view(source, options);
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
  const { cue, sample } = view(validate(source), options);
  return exportReader(source, cue, sample.id);
}

export async function render(source, options) {
  const { cue, ms, sample } = view(validate(source), options);
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    // As in exportReader, only the two trusted functions become script.
    // Send all authored data separately via Playwright's structured arguments.
    await page.addScriptTag({ content: [validateDrawing, drawScene].join('\n') });
    await page.evaluate(({ source, cue, ms, signals }) => {
      document.body.style.margin = '0';
      window.drawScene(document.body, source, cue, ms, signals);
    }, { source, cue, ms, signals: sample.signals });
    const png = await page.screenshot();
    return { mimeType: 'image/png', data: png.toString('base64') };
  } finally {
    await browser.close();
  }
}
