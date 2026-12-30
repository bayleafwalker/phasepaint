import { validateDrawing } from '../studio/reader.mjs';

const colors = {
  pine: ['#115846', '#d5ecdf'], ocean: ['#215a77', '#dbecf4'],
  rust: ['#a03f27', '#fbe0d5'], amber: ['#885009', '#ffebbb'],
  plum: ['#6d447d', '#efe0f9'], graphite: ['#263331', '#e4e6e2'],
};

function boundary(shape, dx, dy) {
  const scale = shape.type === 'ellipse'
    ? Math.hypot(dx / shape.w, dy / shape.h)
    : Math.max(Math.abs(dx / shape.w), Math.abs(dy / shape.h));
  const k = scale ? 0.5 / scale : 0;
  return [shape.x + shape.w / 2 + dx * k, shape.y + shape.h / 2 + dy * k];
}

function connector(link, objects, time) {
  const from = objects.get(link.from);
  const to = objects.get(link.to);
  const bx = to.x + to.w / 2;
  const ay = from.y + from.h / 2;
  const dx = bx - (from.x + from.w / 2);
  const dy = (to.y + to.h / 2) - ay;
  const path = link.route === 'elbow' && Math.abs(dx) > from.w / 2 && Math.abs(dy) > to.h / 2
    ? [boundary(from, dx, 0), [bx, ay], boundary(to, 0, -dy)]
    : [boundary(from, dx, dy), boundary(to, -dx, -dy)];
  const endpoints = [link.from, link.to];
  if (link.reverse) {
    endpoints.reverse();
    path.reverse();
  }
  const [x, y] = path.at(-1);
  const [u, v] = path.at(-2);
  const angle = Math.atan2(y - v, x - u);
  if (link.moving === false) return { endpoints, path, angle, mark: null };
  const lengths = path.slice(1).map(([x, y], i) => Math.hypot(x - path[i][0], y - path[i][1]));
  let distance = (time % link.period) / link.period * lengths.reduce((sum, length) => sum + length, 0);
  for (const [i, length] of lengths.entries()) {
    if (distance <= length || i === lengths.length - 1) {
      const ratio = length ? Math.min(distance / length, 1) : 0;
      const [x, y] = path[i];
      return {
        endpoints, path, angle,
        mark: [x + (path[i + 1][0] - x) * ratio, y + (path[i + 1][1] - y) * ratio],
      };
    }
    distance -= length;
  }
}

export function snapshot(draw, cueId, time, signals) {
  validateDrawing(draw);
  const cue = draw.cues.find(value => value.id === cueId);
  if (!cue) throw Error('Unknown drawing cue ' + cueId);
  if (!Number.isSafeInteger(time) || time < 0) throw RangeError('Expected unsigned milliseconds');
  const active = [...draw.items, ...cue.items];
  for (const label of [draw.title, cue.title, cue.caption, ...active.map(item => item.text ?? '')]) {
    if (/\p{Surrogate}|[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(label))
      throw Error('The handout cannot lay out unpaired surrogates or C0 control characters');
  }
  const byId = new Map(active.map(value => [value.id, value]));
  const items = active.map(item => {
    const [stroke, fill] = colors[item.tone];
    if (item.type === 'link') {
      const geometry = connector(item, byId, time);
      return {
        id: item.id, type: item.type, stroke,
        ...geometry, names: geometry.endpoints.map(id => byId.get(id).text || id),
      };
    }
    if (item.type === 'ink')
      return { id: item.id, type: 'ink', stroke, points: item.points, width: item.width };
    const { id, type, x, y, w, h, text, lang, align, size } = item;
    const reading = item.binding ? {
      signal: item.binding.signal, unit: item.binding.unit,
      value: signals?.[item.binding.signal]?.value ?? null,
    } : null;
    return { id, type, x, y, w, h, text, lang, align, size, reading, stroke, fill };
  });
  return { title: draw.title, cue: cue.id, heading: cue.title, caption: cue.caption, time, items };
}
