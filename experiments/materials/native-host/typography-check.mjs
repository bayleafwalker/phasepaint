// Exercise actual offline labels and exported PDFs, including intentional overflow.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { chromium } from 'playwright';
import { exportReader } from '../studio/present.mjs';
import { publish } from './handout.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'phasepaint-type-'));
const file = name => join(tmp, name);
const label = (id, x, y, lang, text) => ({
  type: 'text', tone: 'graphite', align: 'start', size: 23, w: 360, h: 170, id, x, y, lang, text,
});
const drawing = {
  format: 'phasepaint.drawing/1', id: 'types', revision: 1, title: 'Sorting office',
  cues: [{ id: 'labels', title: 'Night post', caption: 'End of shift', items: [] }],
  items: [
    label('latin', 50, 30, 'fi', 'Hyvää yötä\nCafe\u0301'),
    label('rtl', 535, 30, 'ar', 'صندوق الفرز\nوردية 357'),
    label('mixed', 50, 300, 'ja', 'Post 42 · 配達済み\n夜間運行'),
    label('wrap', 535, 300, 'en', 'Collect the last letters from the platform before the train arrives.'),
  ],
};

async function inspectBrowser(browser, doc) {
  const page = await browser.newPage({ offline: true, reducedMotion: 'reduce' });
  const html = file(doc.id + '.html');
  writeFileSync(html, exportReader(doc, 'labels'));
  await page.goto(pathToFileURL(html).href);
  await page.evaluate(() => document.fonts.ready);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument');
  const labels = {};
  for (const { id, text } of doc.items) {
    const selector = '#view [data-id=' + id + '] div';
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
    const result = await page.locator(selector).evaluate(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const rows = new Set([...range.getClientRects()].filter(r => r.width).map(r => Math.round(r.top)));
      return { text: node.textContent, direction: getComputedStyle(node).direction,
        clipped: node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth,
        lines: rows.size };
    });
    assert.equal(result.text, text);
    labels[id] = { ...result, fonts: fonts.filter(f => f.glyphCount).map(f => f.familyName) };
  }
  await page.pdf({ path: file(doc.id + '.pdf'), preferCSSPageSize: true, printBackground: true });
  await page.context().close();
  return labels;
}

function checkPrint(path) {
  const text = execFileSync('pdftotext', ['-f', '1', '-l', '1', path, '-'], { encoding: 'utf8' });
  for (const word of ['Hyvää', '配達済み', '夜間運行', 'Collect', 'arrives.'])
    assert.ok(text.includes(word), path + ' lost ' + word);
  assert.match(text, /\p{Script=Arabic}/u, 'lost Arabic glyphs');
  const fonts = execFileSync('pdffonts', ['-f', '1', '-l', '1', path], { encoding: 'utf8' })
    .trimEnd().split('\n').slice(2);
  assert.ok(fonts.length >= 2, 'expected multiple fonts');
  for (const font of fonts) assert.match(font, /\syes\s+(yes|no)\s+yes\s+\d+\s+\d+\s*$/);
  if (process.env.FONTCONFIG_FILE?.endsWith('/serif-proof.conf'))
    assert.ok(fonts.some(line => line.includes('DejaVuSerif')), 'alternate font did not reach PDF');
  return [...new Set(fonts.map(line => line.split(/\s/)[0]))];
}

// Read the printed page through a separate PDF renderer at 72 dpi.
// Convert from drawing coordinates to points using the handout page contract.
async function checkRaster(path) {
  execFileSync('pdftoppm', ['-singlefile', '-png', '-r', '72', path, file('page')]);
  const { data, info } = await sharp(file('page.png')).greyscale().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [842, 595]);
  const ink = Object.fromEntries(drawing.items.map(({ id }) => [id, 0]));
  for (let y = 106; y < 537; y++) for (let x = 37; x < 805; x++) {
    if (data[y * info.width + x] > 170) continue;
    const px = (x - 36) * 960 / 770, py = (y - 105) * 960 / 770;
    const item = drawing.items.find(a => px >= a.x - 1 && px <= a.x + a.w + 1 &&
      py >= a.y - 1 && py <= a.y + a.h + 1);
    assert.ok(item, 'ink outside authored boxes');
    ink[item.id]++;
  }
  for (const count of Object.values(ink)) assert.ok(count > 100, 'empty printed label');
  return ink;
}

let browser;
try {
  browser = await chromium.launch({ args: ['--disable-gpu'], executablePath: process.env.CHROME || process.env.TEST_CHROME });
  const web = await inspectBrowser(browser, drawing);
  const native = publish({ drawing, output: file('native') });
  const pdf = file('native/Handout.pdf');
  const rows = {};
  for (const { id, text } of drawing.items) {
    const printed = native.labels[id];
    assert.equal(printed.missingGlyphs, 0, id);
    assert.equal(printed.clipped, false, id);
    assert.equal(web[id].clipped, false, id);
    assert.equal(printed.lines.join('').replaceAll(' ', ''), text.replace(/[ \n]/g, ''));
    rows[id] = [web[id].lines, printed.lines.length];
    if (id === 'wrap') assert.ok(rows[id].every(n => n > 1));
    else {
      assert.equal(web[id].lines, 2);
      assert.deepEqual(printed.lines, text.split('\n'));
    }
  }
  assert.equal(web.rtl.direction, 'rtl');
  assert.ok(new Set(web.mixed.fonts).size >= 2, 'use a Latin system font with Japanese fallback');
  console.log({ rows, browserFallback: web.mixed.fonts, nativeFonts: checkPrint(pdf),
    browserFonts: checkPrint(file('types.pdf')), ink: await checkRaster(pdf) });

  const overflow = { ...drawing, id: 'overflow', items: [
    { ...drawing.items[3], h: 24, w: 110 },
    label('missing', 50, 30, 'en', 'Noncharacter \u{10ffff}'),
  ] };
  const narrow = publish({ drawing: overflow, output: file('narrow') });
  assert.ok(narrow.labels.missing.missingGlyphs > 0);
  assert.ok(narrow.labels.wrap.clipped);
  assert.ok((await inspectBrowser(browser, overflow)).wrap.clipped);
  assert.ok(readFileSync(file('narrow/Reading-order.txt'), 'utf8').includes(overflow.items[0].text));
  console.log('Confirmed missing glyph, overflow in both hosts and full transcript recovery.');
} finally {
  await browser?.close();
  rmSync(tmp, { recursive: true, force: true });
}
