import { isDeepStrictEqual as same } from 'node:util';

export function timing() {
  return {
    format: 'phasepaint.timing/1', id: 'timing', title: 'Voltage and timing', revision: 1,
    state: { voltage: 3, frequency: 3, delay: 1, freeze: false, heldMargin: 1 },
    items: [
      { id: 'controller', text: 'Voltage controller' },
      { id: 'path', text: 'Critical path' },
      { id: 'monitor', text: 'Timing monitor' },
      { id: 'clock', text: 'Clock' },
      { id: 'recovery', text: 'Recovery unit' },
    ],
    cues: [
      { id: 'measure', title: 'Measure', caption: 'Increase frequency to shorten the time available for the result to arrive.' },
      { id: 'control', title: 'Adjust', caption: 'Apply the feedback step. Raising voltage shortens the path delay by one tick per level.' },
      { id: 'recover', title: 'Recover', caption: 'Freeze the reading and add delay. A late result triggers a retry even if the monitor misses it.' },
    ],
  };
}

// A single trusted reader for Node inspection, stills, the MCP App and offline
// presentations. Only the data varies across authored revisions.
export function timingRuntime() {
  const limits = {
    voltage: [1, 5], frequency: [1, 5], delay: [0, 6], heldMargin: [-12, 12],
  };
  const fields = { controller: ['voltage'], path: ['delay'], monitor: ['freeze', 'heldMargin'], clock: ['frequency'], recovery: [] };
  const inputs = { controller: ['monitor'], path: ['controller'], monitor: ['clock', 'path'], clock: [], recovery: ['clock', 'path'] };
  const focus = { measure: ['clock', 'path'], control: ['controller', 'monitor'], recover: ['recovery'] };
  const stateSchema = {
    type: 'object', additionalProperties: false,
    properties: Object.fromEntries([...Object.entries(limits).map(([name, [minimum, maximum]]) =>
      [name, { type: 'integer', minimum, maximum }]), ['freeze', { type: 'boolean' }]]),
  };
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  function exact(value, keys) {
    if (!record(value) || Object.keys(value).length !== keys.length || keys.some(k => !Object.hasOwn(value, k)))
      throw Error('Invalid timing record. Expected ' + keys.join(', '));
  }
  function checkState(value) {
    if (!record(value)) throw Error('Expected timing state');
    for (const [k, v] of Object.entries(value)) {
      if (k === 'freeze' ? typeof v !== 'boolean' :
        !Object.hasOwn(limits, k) || !Number.isInteger(v) || v < limits[k][0] || v > limits[k][1])
        throw Error('Invalid timing input ' + k);
    }
  }
  function label(value, length) {
    if (typeof value !== 'string' || !value.trim() || value.length > length || /[\x00-\x1f]/.test(value))
      throw Error('Expected a timing label of 1–' + length + ' characters');
  }
  function validate(source) {
    exact(source, ['format', 'id', 'revision', 'title', 'state', 'items', 'cues']);
    if (source.format !== 'phasepaint.timing/1' || source.id !== 'timing' ||
        !Number.isSafeInteger(source.revision) || source.revision < 1) throw Error('Invalid timing diagram');
    label(source.title, 38);
    exact(source.state, Object.keys(stateSchema.properties));
    checkState(source.state);
    for (const [list, ids, cue] of [[source.items, Object.keys(fields), false], [source.cues, Object.keys(focus), true]]) {
      if (!Array.isArray(list) || list.length !== ids.length) throw Error('Invalid timing topology');
      for (const [i, id] of ids.entries()) {
        const part = list[i];
        exact(part, cue ? ['id', 'title', 'caption'] : ['id', 'text']);
        if (part.id !== id) throw Error('Expected timing component ' + id);
        if (cue) {
          label(part.title, 20);
          label(part.caption, 100);
        } else label(part.text, 22);
      }
    }
    return source;
  }
  const phaseAt = ms => ((ms % 3000 + 3000) % 3000) / 3000;
  const signed = n => n > 0 ? '+' + n : String(n);
  const ticks = n => signed(n) + (Math.abs(n) === 1 ? ' tick' : ' ticks');
  function evaluate({ voltage, frequency, delay, freeze, heldMargin }) {
    const period = 12 - frequency;
    const propagation = 10 - voltage + delay;
    const margin = period - propagation;
    const measuredMargin = freeze ? heldMargin : margin;
    const nextVoltage = Math.max(1, Math.min(5, voltage + (measuredMargin < 0 ? 1 : measuredMargin >= 2 ? -1 : 0)));
    const violation = margin < 0;
    const action = nextVoltage > voltage ? 'Raise to ' + nextVoltage : nextVoltage < voltage ? 'Lower to ' + nextVoltage :
      measuredMargin < 0 ? 'At maximum' : measuredMargin >= 2 ? 'At minimum' : 'Hold at ' + voltage;
    return { period, propagation, margin, measuredMargin, nextVoltage, action, violation, recovery: violation ? 'Retry' : 'Idle' };
  }

  function inspect(source, { cue = 'measure', ms = 620, state: patch = {}, snapshot } = {}) {
    validate(source);
    if (snapshot !== undefined) throw Error('Use state for timing diagrams');
    if (typeof cue !== 'string' || !Object.hasOwn(focus, cue)) throw Error('Unknown timing cue');
    if (!Number.isFinite(ms)) throw Error('Expected a time in milliseconds');
    checkState(patch);
    const state = { ...source.state, ...patch };
    const signals = evaluate(state);
    const { period, propagation, margin, measuredMargin, action, recovery, violation } = signals;
    const values = {
      controller: 'Level ' + state.voltage + ' · ' + action,
      path: propagation + ' ticks',
      monitor: (state.freeze ? 'Frozen ' : 'Live ') + ticks(measuredMargin),
      clock: 'Rate ' + state.frequency + ' · ' + period + ' ticks',
      recovery: recovery + ' · ' + (violation ? 'Late' : 'On time'),
    };
    const objects = source.items.map(item => ({
      ...item, type: 'component', dependsOn: item.id === 'monitor' && state.freeze ? [] : [...inputs[item.id]],
      editable: ['text', ...fields[item.id]],
      ...Object.fromEntries(fields[item.id].map(k => [k, state[k]])), value: values[item.id],
    }));
    const description = objects.map(o => o.text + ' · ' + o.value + '.').join(' ') + ' Actual margin ' + ticks(margin) + '.';
    return {
      id: source.id, title: source.title, revision: source.revision, cue, ms, turn:phaseAt(ms), state, signals, description, objects,
      cues: source.cues.map(c => ({ ...c, visible: Object.keys(fields), focus: [...focus[c.id]] })),
    };
  }
  function animate(svg, ms) {
    const turn = phaseAt(ms);
    const wire = svg.querySelector('[data-wire]');
    const location = wire.getPointAtLength(turn * wire.getTotalLength());
    svg.querySelector('[data-pulse]').setAttribute('transform', 'translate(' + location.x + ' ' + location.y + ')');
    svg.querySelector('[data-scan]').setAttribute('x', 232 + turn * 690);
  }

  function draw(root, source, options) {
    const { title, ms, cue, cues, objects, description, signals } = inspect(source, options);
    const { period, propagation, margin, violation } = signals;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    root.replaceChildren(svg);
    svg.setAttribute('viewBox', '0 0 960 540');
    svg.setAttribute('role', 'img');
    svg.style.cssText = 'width:100%;display:block;font:18px system-ui,sans-serif';
    const current = cues.find(c => c.id === cue);
    svg.setAttribute('aria-label', [title, current.title, current.caption, description].join('. '));
    const ink = '#113240', paper = '#f5f8f6', teal = '#006968', mint = '#b0eee1', blue = '#285a9b';
    const status = violation ? '#9c3420' : teal;
    const make = (name, attrs, parent = svg) => {
      const node = document.createElementNS(svg.namespaceURI, name);
      for (const [k,v] of Object.entries(attrs)) node.setAttribute(k, v);
      parent.append(node);
      return node;
    };
    function text(parent, x, y, value, size, fill = ink, weight = 500, max = 900) {
      const el = make('text', { x, y, fill, 'font-size':size, 'font-weight':weight }, parent);
      el.textContent = value;
      if (el.getComputedTextLength() > max) {
        el.setAttribute('textLength', max);
        el.setAttribute('lengthAdjust', 'spacingAndGlyphs');
      }
    }
    const rect = (parent, x, y, width, height, fill, extra = {}) => make('rect', { x, y, width, height, fill, ...extra }, parent);
    const path = (parent, d, color, width = 2, extra = {}) =>
      make('path', { d, fill:'none', stroke:color, 'stroke-width':width, ...extra }, parent);
    function group(obj) {
      return make('g', { 'data-id':obj.id, 'aria-label':obj.text + ' · ' + obj.value });
    }
    rect(svg, 0, 0, 960, 540, paper);
    text(svg, 32, 46, title, 32, ink, 720, 660);
    text(svg, 730, 41, current.title, 20, teal, 700, 192);
    text(svg, 32, 79, current.caption, 18, ink, 480, 896);

    // The circuit shows the next voltage decision. The independent cursor on
    // the ruler sweeps a fixed span so changing the clock never resets time.
    path(svg, 'M160 150 H800 V232 H160 Z', teal, 3, { 'data-wire':'' });
    for (const x of [330,650]) path(svg, 'M' + (x-8) + ' 142 l8 8 -8 8', teal, 3);
    path(svg, 'M335 224 l-8 8 8 8', teal, 3);
    rect(svg, 386, 218, 188, 28, paper);
    text(svg, 398, 238, 'Measured margin', 17, teal, 650, 165);
    make('circle', { r:7, fill:'#de7800', stroke:paper, 'stroke-width':2, 'data-pulse':'' });
    for (const [i, obj] of objects.slice(0,3).entries()) {
      const g = group(obj), x = 32 + 320*i, active = current.focus.includes(obj.id);
      rect(g, x, 103, 256, 94, active ? ink : 'white', { stroke:active ? ink : '#668189', 'stroke-width':2, rx:6 });
      text(g, x+16, 137, obj.text, 20, active ? paper : ink, 600, 224);
      text(g, x+16, 174, obj.value, 22, active ? mint : teal, 680, 224);
    }

    rect(svg, 0, 267, 960, 203, '#e3eded');
    const x = t => 232 + t * 46;
    for (let t = 0; t <= 15; t++) {
      path(svg, 'M' + x(t) + ' 304 V436', '#bbcecf', 1);
      text(svg, x(t)-5, 294, t, 14);
    }
    text(svg, 32, 294, 'Time in ticks', 16);
    const clock = group(objects[3]);
    const clockColor = current.focus.includes('clock') ? paper : blue;
    if (current.focus.includes('clock')) rect(clock, 24, 305, 189, 60, blue, { rx:4 });
    text(clock, 32, 330, objects[3].text, 18, clockColor, 650, 171);
    text(clock, 32, 355, objects[3].value, 17, clockColor, 500, 171);
    let wave = 'M232 350';
    for (let t = 0; t < 15; t += period / 2)
      wave += (t % period ? ' v32' : ' v-32') + ' H' + x(Math.min(15, t + period / 2));
    path(clock, wave, blue, 4);
    path(clock, 'M' + x(period) + ' 304 V442', blue, 2, { 'stroke-dasharray':'5 4' });
    text(clock, x(period)-37, 459, 'Deadline', 16, blue, 680);

    text(svg, 32, 394, 'Result arrives', 18, ink, 650);
    rect(svg, 232, 375, propagation*46, 23, teal);
    if (violation) rect(svg, x(period), 375, -margin*46, 23, status);
    make('circle', { cx:x(propagation), cy:386.5, r:8, fill:status, stroke:paper, 'stroke-width':3 });
    text(svg, 32, 433, 'Margin  ' + ticks(margin), 18, status, 700);
    path(svg, 'M' + x(propagation) + ' 415 v12 H' + x(period) + ' v-12', status, 3);
    rect(svg, 232, 304, 2.5, 132, '#b46200', { 'data-scan':'' });

    const recovery = group(objects[4]);
    rect(recovery, 0, 470, 960, 70, current.focus.includes('recovery') ? status : ink);
    text(recovery, 32, 514, objects[4].text, 19, paper, 600, 222);
    text(recovery, 278, 514, objects[4].value, 22, violation ? '#ffddab' : mint, 700);
    text(svg, 682, 514, 'Illustrative levels only', 17, paper, 500);
    animate(svg, ms);
    return svg;
  }

  // Keep the host's partial overrides separate from source defaults. In a
  // revision comparison only the inputs the user touched remain overridden.
  function controls(root, source, options, onChange) {
    let patch = options.state ?? {};
    const panel = document.createElement('section');
    panel.style.cssText = 'display:flex;flex-wrap:wrap;gap:12px 14px;align-items:center;padding:12px 16px';
    panel.setAttribute('aria-label', 'Simulation');
    root.replaceChildren(panel);
    const bindings = [];
    function sync() {
      const result = inspect(source, { state:patch });
      for (const apply of bindings) apply(result);
    }
    function change(next) {
      patch = next;
      sync();
      onChange(patch);
    }
    for (const [key, name] of [['voltage','Voltage'], ['frequency','Frequency'], ['delay','Added delay']]) {
      const label = document.createElement('label');
      label.style.cssText = 'flex:1 1 123px';
      const input = document.createElement('input');
      input.style.cssText = 'width:100%;margin:8px 0 0;display:block;min-width:0';
      input.type = 'range';
      input.name = key;
      input.setAttribute('aria-label', name);
      [input.min, input.max] = limits[key];
      input.oninput = () => change({ ...patch, [key]:input.valueAsNumber });
      const value = document.createElement('b');
      label.append(name + ' ', value, input);
      panel.append(label);
      bindings.push(({state}) => { value.textContent = input.value = state[key]; });
    }
    const label = document.createElement('label'), freeze = document.createElement('input');
    freeze.type = 'checkbox';
    freeze.name = 'freeze';
    label.append(freeze, ' Freeze monitor');
    freeze.onchange = () => change({ ...patch, freeze:freeze.checked, heldMargin:inspect(source, { state:patch }).signals.margin });
    const step = document.createElement('button'), reset = document.createElement('button');
    step.textContent = 'Apply feedback';
    step.onclick = () => change({ ...patch, voltage:inspect(source, { state:patch }).signals.nextVoltage });
    reset.textContent = 'Reset inputs';
    reset.onclick = () => change({});
    panel.append(label, step, reset);
    bindings.push(({state,signals}) => {
      freeze.checked = state.freeze;
      step.disabled = signals.nextVoltage === state.voltage;
    });
    sync();
  }
  return { validate, inspect, stateSchema, exact, draw, animate, controls };
}

const { validate, inspect, stateSchema, exact } = timingRuntime();
export { validate, inspect, stateSchema };

export function compare(before, after, options = {}) {
  const a = inspect(before, options), b = inspect(after, options);
  // A controlled view can mask an authored change. Retain the edited
  // component in the report even if the override makes its values equal.
  const changed = a.objects.filter((item, i) => !same(item, b.objects[i]) ||
    item.editable.some(k => before.state[k] !== after.state[k])).map(o => o.id);
  const cues = a.cues.filter((cue, i) => changed.length || a.title !== b.title || !same(cue, b.cues[i])).map(c => c.id);
  return { changed, cues, routes: [], added: [], removed: [], reordered: [], before: a.signals, after: b.signals };
}

export function edit(source, operations, protect = [], { mode = 'restricted', cue } = {}) {
  const { objects } = inspect(source, { cue });
  if (!Array.isArray(operations) || !operations.length || operations.length > 32)
    throw Error('A timing proposal needs 1–32 operations');
  if (!Array.isArray(protect)) throw Error('Expected protected IDs');
  const next = structuredClone(source);
  for (const op of operations) {
    if (mode === 'structure') {
      exact(op, ['op', 'id', 'title', 'caption']);
      const item = next.cues.find(c => c.id === op.id);
      if (op.op !== 'retitleCue' || !item) throw Error('Timing supports retitleCue only in structure mode');
      item.title = op.title;
      item.caption = op.caption;
    } else {
      if (mode !== 'restricted') throw Error('Unknown diagram edit mode');
      exact(op, ['id', 'set']);
      const object = objects.find(o => o.id === op.id);
      if (!object || !op.set || typeof op.set !== 'object' || !Object.keys(op.set).length) throw Error('Expected a timing component and edits');
      for (const [k, v] of Object.entries(op.set)) {
        if (!object.editable.includes(k)) throw Error('Cannot set ' + k + ' on ' + op.id);
        if (k === 'text') next.items.find(item => item.id === op.id).text = v;
        else next.state[k] = v;
      }
    }
    validate(next);
  }
  if (same(source, next)) throw Error('The proposal changes nothing');
  const { changed, cues } = compare(source, next);
  for (const id of protect) {
    if (![...next.items, ...next.cues].some(o => o.id === id)) throw Error('Unknown protected object: ' + id);
    if (changed.includes(id) || cues.includes(id)) throw Error('Changed protected object: ' + id);
  }
  next.revision++;
  return validate(next);
}

function present() {
  const el = id => document.getElementById(id);
  const { source, view } = JSON.parse(el('data').textContent);
  const runtime = timingRuntime();
  document.title = source.title;
  const cue = el('cue'), time = el('ms'), play = el('play');
  cue.replaceChildren(...source.cues.map(c => new Option(c.title, c.id)));
  cue.value = view.cue;
  let svg, animation;
  function show() {
    const { description, cues } = runtime.inspect(source, view);
    svg = runtime.draw(el('diagram'), source, view);
    el('status').textContent = description;
    el('caption').textContent = cues.find(c => c.id === view.cue).caption;
  }
  function displayTime() {
    time.value = ((view.ms % 3000) + 3000) % 3000;
    el('value').textContent = Math.floor(time.valueAsNumber) + ' ms';
  }
  function pause() {
    cancelAnimationFrame(animation);
    animation = null;
    play.textContent = 'Play';
  }
  play.onclick = () => {
    if (animation != null) return pause();
    const start = performance.now(), initial = view.ms;
    play.textContent = 'Pause';
    function tick(now) {
      view.ms = initial + Math.max(0, now - start);
      runtime.animate(svg, view.ms);
      displayTime();
      animation = requestAnimationFrame(tick);
    }
    animation = requestAnimationFrame(tick);
  };
  time.oninput = () => { pause(); view.ms = time.valueAsNumber; displayTime(); runtime.animate(svg, view.ms); };
  cue.onchange = () => { view.cue = cue.value; show(); };
  runtime.controls(el('controls'), source, view, state => { view.state = state; show(); });
  displayTime();
  show();
}

export function portable(source, options = {}) {
  const { cue, ms } = inspect(source, options);
  const data = JSON.stringify({ source, view: { cue, ms, state: options.state } }).replaceAll('<', '\\u003c');
  return `<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Phasepaint · Timing</title>
<style>
*{box-sizing:border-box}
body{background:#dde7e6;color:#113240;margin:0;font:16px/1.5 system-ui,sans-serif;accent-color:#006968}
main{max-width:960px;margin:auto;background:#fff}
nav{display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:12px 16px;background:#113240;color:white}
nav label{display:flex;align-items:center;gap:10px;min-width:0}
nav label:last-child{flex:1 1 270px}
#ms{flex:1;min-width:60px}
#value{font-variant-numeric:tabular-nums;min-width:72px}
button,select{font:inherit;font-weight:600;cursor:pointer;background:#b0eee1;border:0;border-radius:4px;color:#113240;padding:7px 12px;min-width:0}
button:disabled{opacity:.55}
#play{background:#ffcf80;min-width:80px}
#controls button{background:#006968;color:white}
input{cursor:pointer}
p,details{margin:0;padding:10px 16px;overflow-wrap:anywhere}
details{border-top:1px solid #b1c7ce}
summary{font-weight:bold;cursor:pointer}
#caption{display:none}
@media(max-width:680px){#caption{display:block;font-weight:600} main{font-size:15px}}
</style>
<main>
<div id="diagram"></div>
<nav aria-label="Presentation">
<label>Cue<select id="cue"></select></label>
<button id="play">Play</button>
<label>Animation<input id="ms" type="range" min="0" max="2999" step="1"><span id="value"></span></label>
</nav>
<p id="caption"></p>
<div id="controls"></div>
<p id="status" aria-live="polite"></p>
<details><summary>How the model works</summary>
<p>One tick is an illustrative unit. The deadline is 12 minus frequency level. The result arrives after 10 minus voltage level plus added delay. Only a negative margin triggers a retry.</p>
<p>The controller raises voltage one level for a negative reading and lowers it for two or more spare ticks. It holds at zero or one tick. Freeze the monitor to keep the current reading while changing the path. Apply feedback to advance one decision. The animation repeats every three seconds, independently of these decisions.</p>
</details>
</main>
<script type="application/json" id="data">${data}</script>
<script>${timingRuntime}
(${present})();</script></html>`;
}
