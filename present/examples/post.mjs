// Rebuild with node present/examples/post.mjs. Only the generator needs the model.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { simulate, SAMPLE_MS, TICKS_PER_SECOND } from '../../experiments/materials/queue/model.mjs';

const duration = 14000;
const retry = simulate({ outage: true });
const skip = simulate({ outage: true, classified: true });
const samples = skip.samples.slice(0, duration / SAMPLE_MS + 1);
const lead = samples.map((row, i) => row[4] - retry.samples[i][4]);

// One coordinate system for the 100 ms counts and the 3,600 Hz event record.
const left = 235, right = 1145, zero = 341, unit = 3;
const x = ms => left + (right - left) * ms / duration;
const y = value => zero - unit * value;
const palette = {
  midnight: ['#0b172b', '#0b2037', '#09192b'],
  ice: '#f1f7ff', mist: '#aec3da', sea: '#54e3ce', gold: '#ffcf73',
  coral: '#ff8978', grid: '#2a435a', ink: '#09182b',
  rise: ['#25cbbd', '#168f93', '#18435c'],
};
function sampled(values) {
  // Coalesce only identical readings. Distinct samples always have a step edge.
  const keys = [];
  values.forEach((v, i) => {
    if (!i || v !== values[i - 1]) keys.push(i * SAMPLE_MS, v);
  });
  return { curve: 'step', keys };
}
const tracks = {
  skip: sampled(samples.map(r => r[4])),
  retry: sampled(retry.samples.slice(0, samples.length).map(r => r[4])),
  lead: sampled(lead),
  cursor: { keys: [0, left, duration, right] },
  pulse: { period: 2200, curve: 'smooth', keys: [0, 0.14, 1100, 0.37, 2200, 0.14] },
};
const path = (d, fill, options = {}) => ({ path: d, fill, ...options });
const line = (d, stroke, width = 1, options = {}) =>
  path(d, 'none', { stroke, width, ...options });
const text = (label, x, y, size, fill = 'ice', options = {}) =>
  ({ text: label, x, y, size, fill, ...options });
const disc = r => `M${-r} 0a${r} ${r} 0 1 0 ${2*r} 0a${r} ${r} 0 1 0 ${-2*r} 0Z`;
const policies = [
  { id: 'skip', title: 'Skip invalid', color: 'sea', run: skip, row: 451 },
  { id: 'retry', title: 'Retry all', color: 'gold', run: retry, row: 507 },
];

function counter({ id, title, color }, i) {
  return { id: id + '-total', x: 846 + 213*i, y: 48, group: [
    text(title, 0, 0, 23, color, { weight: 700, align: 'middle' }),
    text('{}', 0, 64, 62, 'ice', { value: id, weight: 700, align: 'middle' }),
    text('delivered', 0, 95, 21, 'mist', { align: 'middle' }),
  ] };
}

function attempts({ id, title, color, run, row }) {
  const events = run.trail(357).filter(e => ['delay', 'dead', 'ack'].includes(e.kind));
  const group = [
    text(title, 46, 8, 23, color, { weight: 700 }),
    line('M235 0H770', 'grid', 2),
  ];
  for (const { tick, kind, attempt } of events) {
    const ms = tick * 1000 / TICKS_PER_SECOND;
    const when = id + '-attempt-' + attempt;
    // Show an outcome at the first whole millisecond that includes this event.
    tracks[when] = { curve: 'step', keys: [0, 0, Math.ceil(ms), 1] };
    const success = kind === 'ack';
    const mark = success ? 'M-6 0L-2 4L6 -5' : 'M-4 -4L4 4M4 -4L-4 4';
    const tint = success ? 'sea' : 'coral';
    group.push({ id: when, x: +x(ms).toFixed(3), group: [
      path(disc(13), 'ink', { stroke: 'mist', width: 1.5, opacity: 0.6 }),
      { opacity: when, group: [
        path(disc(13), tint), line(mark, 'ink', 3.5),
      ] },
    ] });
    if (kind !== 'delay') {
      const result = success ? 'Delivered' : 'Attempts exhausted';
      group.push(text(`${result} · ${(tick / TICKS_PER_SECOND).toFixed(3)} s`, 800, 8, 22,
        tint, { id: id + '-result', opacity: when, weight: 600, note: true }));
    }
  }
  return { id: id + '-letter', y: row, group };
}

const steps = lead.reduce((d, v, i) => !i || v === lead[i-1]
  ? d : d + `H${x(i * SAMPLE_MS)}V${y(v)}`, `M${left} ${zero}`) + `H${right}`;
// The same step trace appears faintly ahead of the playhead. The outer
// group moves its clip with time and the inner group cancels that motion.
const area = steps + `V${zero}Z`;
const trace = [
  { clip: 'M230 180H1150V341H230Z', group: [
    path(area, 'rise', { opacity: 0.43 }), line(steps, 'sea', 4),
  ] },
  { clip: 'M230 343H1150V405H230Z', group: [
    path(area, 'gold', { opacity: 0.22 }), line(steps, 'gold', 4),
  ] },
];

const art = [
  path('M0 0H1200V600H0Z', 'midnight', { id: 'paper' }),
  line('M952 35V145M46 166H1154', 'grid', 1.5),
  ...policies.map(counter),
  text('Skip invalid', 46, 241, 21, 'sea', { weight: 700 }),
  text('lead', 46, 270, 21, 'mist'),
  text('{}', 46, 339, 62, 'ice', { value: 'lead', weight: 700, id: 'lead-count' }),
  { id: 'outage', group: [
    path('M495 181H625V531H495Z', 'coral', { opacity: 0.12 }),
    line('M495 181V531M625 181V531', 'coral', 1.5, { dash: [4, 6], opacity: 0.8 }),
  ] },
  ...[-20, 0, 20, 40].map(v => ({ y: y(v), group: [
    line('M235 0H1145', v ? 'grid' : 'mist', v ? 1 : 1.6),
    text(v > 0 ? '+' + v : String(v), 217, 7, 19, 'mist', { align: 'end' }),
  ] })),
  { id: 'future', opacity: 0.47, group: trace },
  { id: 'history', x: 'cursor', clip: 'M-1200 180H0V405H-1200Z', group: [
    { x: ['cursor', -1, 0], group: trace },
  ] },
  text('Letter #357', 46, 405, 20, 'mist', { weight: 600 }),
  line('M235 538H1145', 'grid', 2),
  text('Time (s)', 46, 571, 21, 'mist'),
  ...Array.from({ length: 8 }, (_, i) => ({ x: x(i * 2000), group: [
    line('M0 534V544', 'mist', 2),
    text(String(i * 2), 0, 571, 21, 'mist', { align: 'middle' }),
  ] })),
  { id: 'playhead', x: 'cursor', group: [
    line('M0 184V409', 'ice', 2, { opacity: 0.53 }),
    path('M-6 181H6L0 190Z', 'ice'),
    { id: 'reading', y: ['lead', -unit, zero], group: [
      path(disc(18), 'ice', { opacity: 'pulse' }),
      path(disc(8), 'ice', { stroke: 'ink', width: 3 }),
    ] },
  ] },
  { clip: 'M230 409H770V534H230Z', group: [
    line('M0 409V534', 'ice', 2, { x: 'cursor', opacity: 0.53 }),
  ] },
  ...policies.map(attempts),
  text('OUTAGE', 560, 209, 19, 'coral', { weight: 700, align: 'middle', note: true }),
];

export const post = {
  format: 'phasepaint.show/1',
  title: 'The last chance for letter #357',
  duration, palette, tracks, art,
  areas: [
    { label: 'Scrub the delivery chart', rect: [235,181,910,215], axis: 'x', at: 0, end: duration },
    ...policies.flatMap(({title,run,row})=>run.trail(357)
      .filter(e=>['delay','dead','ack'].includes(e.kind))
      .map(e=>{
        const ms=e.tick*1000/TICKS_PER_SECOND;
        return { label: title+' · attempt '+e.attempt,
          rect:[Math.round(x(ms))-20,row-20,40,40],at:Math.ceil(ms) };
      }))
  ],
  cues: [
    { id: 'rules', at: 0, label:'Two queues', title: 'Which queue wins?',
      body: 'Two sorting offices get the same 900 letters. One skips retries for invalid addresses.',
      notes: 'A simulation with five workers per office. Each receives 90 letters per second for 10 seconds. Every tenth address is invalid. The chart subtracts Retry all deliveries from Skip invalid deliveries every 100 ms. The faint trace shows the rest of the run.' },
    { id: 'failure', at: 4000, label:'Outage', title: 'Two seconds offline',
      body: 'Even valid letters now fail. Both offices allow three attempts, with a half-second wait before rejoining.',
      notes: 'The outage affects completions from 4 seconds up to, but excluding, 6 seconds. Each attempt takes 50 ms. Follow the three circles on each row for letter #357. Empty circles mark future completions.' },
    { id: 'spent', at: 5506, label:'Last retry', title: 'Too quick for #357',
      body: 'The shorter queue uses all three chances for this valid letter before service returns.',
      notes: 'Skip invalid has fewer repeated jobs competing for workers. Letter #357 finishes its third attempt at tick 19,820 of a 3,600 Hz clock. Its address was never the problem.' },
    { id: 'saved', at: 6889, label:'Recovery', title: 'A longer wait pays off',
      body: 'In Retry all, the same letter waits behind other mail. Its last attempt lands after recovery.',
      notes: 'Step back and forward to compare the last two marks. The second office finishes the third attempt at tick 24,800. Marks use the exact event order, while counts hold the last 100 ms sample.' },
    { id: 'ahead', at: 10000, label:'Early lead', title: 'Ahead at ten seconds',
      body: 'At 10 s, Skip invalid has delivered 37 more letters. Can Retry all catch up?',
      notes: 'At 10 seconds the offices have delivered 692 and 655 letters. Ask which one will have delivered more once both queues empty. The lead peaks at 45 at the 11.1 second sample.' },
    { id: 'reversal', at: 12000, label:'Reversal', title: '13 fewer deliveries',
      body: 'Skip invalid saves 176 attempts overall, but 13 more valid letters run out of chances.',
      notes: 'The last deliveries have landed by 12 seconds. Some invalid letters still have pending retries. Both offices finish by 14 seconds. This outcome depends on the outage and retry schedule. Without the outage both deliver 810.' },
  ],
};

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  writeFileSync(new URL('post.json', import.meta.url), JSON.stringify(post) + '\n');
