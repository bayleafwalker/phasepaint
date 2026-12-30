// Rectangles are half-open in integer world cells. Pixel centres, label
// centres and clip edges are deliberately distinct operations.
export const PERIOD = 5760,
  HZ = 240,
  MAX_SIDE = 16384;
export const worlds = {
  mail: {
    id: "mail",
    name: "The Night Mail",
    w: 68800,
    h: 28800,
    live: { x: 12400, y: 15640, w: 3560, h: 3240 },
    labels: [
      { text: "Clock tower", x: 14192, y: 15966 },
      { text: "Upstairs", x: 14020, y: 16296 },
      { text: "Setting sun", x: 46560, y: 10160 },
      { text: "Viaduct", x: 30480, y: 14080 },
    ],
  },
  field: {
    id: "field",
    name: "Drifting Static",
    w: 3440000,
    h: 1440000,
    live: { x: 3424000, y: 1428000, w: 8600, h: 3600 },
    labels: [
      { text: "Moving field", x: 3428300, y: 1429800 },
      { text: "Far corner", x: 3439660, y: 1439860 },
      { text: "Reference", x: 1720000, y: 720000 },
    ],
  },
};

function integer(n) {
  return Number.isSafeInteger(n);
}
export function phase(tick) {
  if (!integer(tick) || tick < 0)
    throw RangeError("Expected a nonnegative safe integer tick");
  return tick % PERIOD;
}
export function camera(world, x, y, w, h) {
  if (
    ![x, y, w, h].every(integer) ||
    w < 1 ||
    h < 1 ||
    w > world.w ||
    h > world.h
  )
    throw RangeError("Invalid world rectangle");
  return {
    x: Math.min(world.w - w, Math.max(0, x)),
    y: Math.min(world.h - h, Math.max(0, y)),
    w,
    h,
  };
}
export function preset(world, name) {
  const box = world.live;
  const w = world.id === "mail" ? 6880 : 17200,
    h = world.id === "mail" ? 2880 : 7200;
  const y = box.y + Math.floor((box.h - h) / 2);
  if (name === "overview") return camera(world, 0, 0, world.w, world.h);
  if (name === "park") return camera(world, box.x - w, y, w, h);
  if (name === "edge")
    return camera(world, box.x - Math.floor(w * 0.75), y, w, h);
  if (name === "active")
    return camera(world, box.x + Math.floor((box.w - w) / 2), y, w, h);
  if (name === "detail") {
    const label = world.labels[1];
    return camera(world, label.x - 860, label.y - 360, 1720, 720);
  }
  throw RangeError("Unknown camera preset");
}
export function sample(index, span, count) {
  if (
    ![index, span, count].every(integer) ||
    index < 0 ||
    index >= count ||
    count > MAX_SIDE ||
    span < 1 ||
    span > 3440000
  )
    throw RangeError("Invalid sample axis");
  return Math.floor(((2 * index + 1) * span) / (2 * count));
}
export function anchor(view, label, width, height) {
  if (
    label.x < view.x ||
    label.x >= view.x + view.w ||
    label.y < view.y ||
    label.y >= view.y + view.h
  )
    return null;
  return {
    x: ((label.x - view.x + 0.5) * width) / view.w,
    y: ((label.y - view.y + 0.5) * height) / view.h,
  };
}
function lower(edge, span, count) {
  let lo = 0,
    hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sample(mid, span, count) < edge) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
export function damage(view, live, width, height) {
  if (![width, height].every((n) => integer(n) && n >= 1 && n <= MAX_SIDE))
    throw RangeError("Invalid output size");
  const x = lower(live.x - view.x, view.w, width);
  const end = lower(live.x + live.w - view.x, view.w, width);
  const y = lower(live.y - view.y, view.h, height);
  const bottom = lower(live.y + live.h - view.y, view.h, height);
  return x < end && y < bottom ? { x, y, w: end - x, h: bottom - y } : null;
}
export function plan(
  previous,
  world,
  view,
  width,
  height,
  tick,
  force = false,
) {
  const key = [
    world.id,
    world.live.x,
    world.live.y,
    world.live.w,
    world.live.h,
    view.x,
    view.y,
    view.w,
    view.h,
    width,
    height,
  ].join("/");
  const frame = phase(tick);
  const active = damage(view, world.live, width, height);
  const full = force || previous?.key !== key;
  const rect = full
    ? { x: 0, y: 0, w: width, h: height }
    : previous.frame !== frame
      ? active
      : null;
  return { key, frame, active, full, rect };
}
