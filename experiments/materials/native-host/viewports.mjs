import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { preset, worlds } from '../spatial/world.mjs';
import { publish } from './handout.mjs';

const source = url => readFileSync(url, 'utf8');

export async function compareViewports(browser, drawing, file) {
  const page = await browser.newPage();
  const modules = {
    'gpu.mjs': source(new URL('../spatial/gpu.mjs', import.meta.url)),
    'world.mjs': source(new URL('../spatial/world.mjs', import.meta.url)),
  };
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const name = url.pathname.slice(1);
    if (url.origin !== 'https://native-reading.test') return route.abort();
    if (!name) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Viewport control</title>' });
    if (Object.hasOwn(modules, name))
      return route.fulfill({ contentType: 'text/javascript', body: modules[name] });
    return route.abort();
  });
  await page.goto('https://native-reading.test/');
  const jobs = [
    { world: 'mail', name: 'active', tick: 137, size: [192, 80] },
    { world: 'mail', name: 'active', tick: 5760000000137, size: [192, 80] },
    { world: 'mail', name: 'active', tick: 4991, size: [192, 80] },
    { world: 'mail', name: 'edge', tick: 5760000000137, size: [83, 35] },
    { world: 'field', name: 'active', tick: 5760000000137, size: [192, 80] },
    { world: 'field', name: 'overview', tick: 3580, size: [2048, 3] },
    { world: 'field', name: 'detail', tick: 4991, size: [83, 35] },
  ];
  const controls = await page.evaluate(async ({ plate, jobs }) => {
    const { createRenderer } = await import('./gpu.mjs');
    const { worlds, preset } = await import('./world.mjs');
    const canvas = document.createElement('canvas');
    const renderer = createRenderer(canvas, plate);
    const gl = canvas.getContext('webgl2');
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const output = jobs.map(({ world, name, tick, size: [w, h] }) => {
      canvas.width = w;
      canvas.height = h;
      renderer.draw(worlds[world], preset(worlds[world], name), tick, true);
      return Array.from(renderer.pixels());
    });
    return { output, driver: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) };
  }, { plate: source(new URL('../../giga/plate.frag', import.meta.url)), jobs });
  await page.context().close();
  let channels = 0, changed = 0, maximum = 0;
  const reports = [];
  for (const [index, { world, name, size, tick }] of jobs.entries()) {
    const output = file('painting-' + index);
    const view = preset(worlds[world], name);
    const rect = [view.x, view.y, view.w, view.h];
    const report = publish({ output, drawing, cue: 'retry', world, tick, size, rect });
    const rgba = await sharp(join(output, 'painting.png')).ensureAlpha().raw().toBuffer();
    const [w, h] = size;
    assert.equal(report.painting.bytes, w * h * 4);
    assert.equal(rgba.length, w * h * 4);
    const reference = controls.output[index];
    let localChanged = 0, localMax = 0;
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      const flipped = (h - 1 - y) * w * 4;
      for (let x = 0; x < w * 4; x++) {
        const difference = Math.abs(rgba[row + x] - reference[flipped + x]);
        if (difference) localChanged++;
        localMax = Math.max(localMax, difference);
      }
    }
    maximum = Math.max(maximum, localMax);
    changed += localChanged;
    channels += rgba.length;
    reports.push(report.painting);
    console.log(JSON.stringify({ world, name, tick, localChanged, localMax, channels: rgba.length }));
  }
  assert.equal(reports[0].sha256RGBA, reports[1].sha256RGBA);
  assert.notEqual(reports[0].sha256RGBA, reports[2].sha256RGBA);
  console.log(JSON.stringify({ browser: controls.driver, native: reports[0].driver, channels, changed, maximum }));
  // The chosen software-driver pair differs by one quantisation level on
  // some samples. A collective rounding bias can affect a whole gradient.
  assert.ok(maximum <= 1, 'The viewport comparison exceeded one RGBA quantisation level');
}
