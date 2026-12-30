// Optional local experiment. An optional argument keeps the verified MP4 for a device run.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { copyFileSync, constants, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import sharp from 'sharp';

const width = 1200, height = 600, fps = 24;
const read = file => readFileSync(new URL(file, import.meta.url));
const source = read('./examples/lock.json'), reader = read('./show.mjs');
const show = JSON.parse(source);
const frames = show.duration * fps / 1000;
assert.equal(frames, 816, 'Expected the 34-second lock study');
const selected = show.cues.map(({ at }, i) =>
  Math.round((at + (show.cues[i + 1]?.at ?? show.duration)) * fps / 2000));
assert.equal(new Set(selected).size, selected.length);
const describe = bytes => ({
  bytes: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
});
const tmp = mkdtempSync(join(tmpdir(), 'phasepaint-video-'));
const video = join(tmp, 'lock.mp4');
const ff = ['-hide_banner', '-loglevel', 'error', '-filter_threads', '1', '-threads', '1'];
const samples = [];
let browser, encoder;
try {
  const version = execFileSync('ffmpeg', ['-version'], { encoding: 'utf8' }).split('\n')[0];
  browser = await chromium.launch({ executablePath: process.env.CHROME || process.env.TEST_CHROME,
    args: ['--disable-gpu', '--renderer-process-limit=1'] });
  const page = await browser.newPage({ offline: true, viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent('<!doctype html><style>body{margin:0}</style><main style="width:1200px;height:600px"></main>');
  await page.evaluate(async ({ code, show }) => {
    const { createShow } = await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    window.figure = createShow(show).mount(document.querySelector('main'));
    await document.fonts.ready;
  }, { code: reader.toString(), show });
  assert.ok(await page.locator('svg text').count(), 'Missing labels');
  const cdp = await page.context().newCDPSession(page);
  encoder = spawn('ffmpeg', [...ff, '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png',
    '-i', 'pipe:0', '-an', '-c:v', 'libx264', '-threads', '2', '-preset', 'medium',
    '-crf', '18', '-pix_fmt', 'yuv420p', video], { stdio: ['pipe', 'ignore', 'inherit'] });
  const done = once(encoder, 'close');
  let error;
  encoder.stdin.on('error', e => { error = e; });
  for (let i = 0; i < frames; i++) {
    await page.evaluate(ms => window.figure.seek(ms, ms, true), i * 1000 / fps);
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
    const png = Buffer.from(shot.data, 'base64');
    if (selected.includes(i)) samples.push(png);
    if (error) throw error;
    if (!encoder.stdin.write(png)) await once(encoder.stdin, 'drain');
  }
  encoder.stdin.end();
  assert.equal((await done)[0], 0);
  assert.equal(samples.length, selected.length);
  const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height,nb_frames,avg_frame_rate,pix_fmt', '-of', 'json', video])).streams[0];
  assert.deepEqual(info, { width, height, nb_frames: String(frames), avg_frame_rate: fps + '/1', pix_fmt: 'yuv420p' });
  const stride = width * height * 3;
  const decoded = execFileSync('ffmpeg', [...ff, '-i', video,
    '-vf', "select='" + selected.map(i => 'eq(n,' + i + ')').join('+') + "'",
    '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-threads', '1', 'pipe:1'],
  { maxBuffer: (selected.length + 1) * stride });
  assert.equal(decoded.length, selected.length * stride);
  const quality = [];
  for (const [j, png] of samples.entries()) {
    const original = await sharp(png).removeAlpha().raw().toBuffer();
    assert.equal(original.length, stride);
    let sum = 0;
    for (let i = 0; i < stride; i++) sum += (decoded[j * stride + i] - original[i]) ** 2;
    quality.push({ cue: show.cues[j].id, frame: selected[j],
      rgbPSNR: Number((10 * Math.log10(255 ** 2 * stride / sum)).toFixed(2)) });
  }
  if(process.argv[2])copyFileSync(video,process.argv[2],constants.COPYFILE_EXCL);
  const videoSha256=createHash('sha256').update(readFileSync(video)).digest('hex');
  console.log(JSON.stringify({ node: process.version, chromium: browser.version(), version,
    source: describe(source), reader: describe(reader), mp4: statSync(video).size, videoSha256, info, quality }, null, 2));
} finally {
  if (encoder && encoder.exitCode === null) encoder.kill();
  await browser?.close();
  rmSync(tmp, { recursive: true, force: true });
}
