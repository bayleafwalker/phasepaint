import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  worlds,
  preset,
  camera,
  anchor,
  sample,
  damage,
  plan,
  phase,
  PERIOD,
} from "./world.mjs";
import { stops, speeds, boundedShader, palette } from "./gpu.mjs";
import { standalone } from "./build.mjs";

test("sampled world cells agree with arbitrary precision over tiny and wide axes", () => {
  for (const size of [1, 2, 3, 7, 9, 80, 319, 3440, 16383, 16384]) {
    for (const span of [1, 2, 49, 68800, 1440000, 3439999, 3440000]) {
      for (let i = 0; i < size; i++) {
        const expected = Number(
          (BigInt(2 * i + 1) * BigInt(span)) / BigInt(2 * size),
        );
        assert.equal(sample(i, span, size), expected);
        const a = 2 * i + 1,
          d = 2 * size;
        const glsl =
          Math.imul(a, Math.floor(span / d)) +
          Math.floor(Math.imul(a, span % d) / d);
        assert.equal(glsl, expected);
      }
    }
  }
  assert.notEqual(
    Math.floor(Math.imul(6879, 3440000) / 6880),
    sample(3439, 3440000, 3440),
  );
});

test("clipping includes exactly the samples in a half-open world rectangle", () => {
  for (const world of Object.values(worlds)) {
    for (const name of ["overview", "park", "edge", "active", "detail"]) {
      const view = preset(world, name),
        live = world.live;
      for (const [w, h] of [
        [1, 1],
        [9, 5],
        [192, 80],
        [319, 121],
      ]) {
        const rect = damage(view, live, w, h);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const wx = view.x + sample(x, view.w, w),
              wy = view.y + sample(y, view.h, h);
            const inside =
              wx >= live.x &&
              wx < live.x + live.w &&
              wy >= live.y &&
              wy < live.y + live.h;
            const submitted =
              !!rect &&
              x >= rect.x &&
              x < rect.x + rect.w &&
              y >= rect.y &&
              y < rect.y + rect.h;
            assert.equal(inside, submitted);
          }
      }
    }
  }
  const view = { x: 1, y: 1, w: 100, h: 100 },
    sliver = { x: 1, y: 1, w: 1, h: 1 };
  assert.equal(damage(view, sliver, 1, 1), null);
  assert.deepEqual(damage(view, sliver, 100, 100), { x: 0, y: 0, w: 1, h: 1 });
});

test("world anchors survive pan, zoom, tiny output and a round trip to a distant corner", () => {
  for (const world of Object.values(worlds)) {
    for (const label of [
      ...world.labels,
      { x: world.w - 1, y: world.h - 1 },
      { x: 0, y: 0 },
    ]) {
      for (const [width, height] of [
        [1, 1],
        [0.5, 0.25],
        [7, 4],
        [859.5, 359.75],
        [16384, 16384],
      ]) {
        const wide = preset(world, "overview"),
          before = anchor(wide, label, width, height);
        for (const size of [1, 3, 420, 20101]) {
          const v = camera(
            world,
            label.x - Math.floor(size / 2),
            label.y - Math.floor(size / 2),
            size,
            size,
          );
          const at = anchor(v, label, width, height);
          assert.equal(Math.floor(v.x + (at.x * v.w) / width), label.x);
          assert.equal(Math.floor(v.y + (at.y * v.h) / height), label.y);
        }
        assert.deepEqual(anchor(wide, label, width, height), before);
      }
    }
  }
  assert.equal(
    anchor({ x: 0, y: 0, w: 5, h: 5 }, { x: 5, y: 2 }, 32, 32),
    null,
  );
});

test("a parked view never submits time-only updates, even across a billion wraps", () => {
  for (const world of Object.values(worlds)) {
    const park = preset(world, "park"),
      active = preset(world, "active");
    let previous = plan(null, world, park, 192, 80, 0);
    assert.ok(previous.full);
    for (let i = 1; i <= 2880; i++) {
      previous = plan(previous, world, park, 192, 80, i * 2);
      assert.equal(previous.rect, null);
    }
    const moving = plan(previous, world, active, 192, 80, 1);
    assert.ok(moving.full);
    assert.deepEqual(
      plan(moving, world, active, 192, 80, 2).rect,
      moving.active,
    );
    assert.equal(
      plan(moving, world, active, 192, 80, 1 + PERIOD * 1e9).rect,
      null,
    );
    assert.ok(plan(moving, world, active, 193, 80, 1).full);
    assert.ok(plan(moving, world, park, 192, 80, 1).full);
    const changed = { ...world, live: { ...world.live, x: world.live.x + 1 } };
    assert.ok(plan(moving, changed, active, 192, 80, 1).full);
  }
  assert.equal(
    phase(Number.MAX_SAFE_INTEGER),
    Number(BigInt(Number.MAX_SAFE_INTEGER) % 5760n),
  );
});

test("palette endpoints and speeds match the public Night Mail viewer", () => {
  const viewer = readFileSync(
    new URL("../../../web/night.js", import.meta.url),
    "utf8",
  );
  const data = viewer.match(
    /const stops=\[([\s\S]+?)\]\s*const speeds=\[([\d,]+)\]/,
  );
  assert.deepEqual(data[1].match(/[0-9a-f]{6}/g), stops);
  assert.deepEqual(data[2].split(",").map(Number), speeds);
  assert.deepEqual(palette(0), palette(5760));
  assert.notDeepEqual(palette(0), palette(1200));
});

test("standalone includes local sources and refuses unexpected shader revisions", () => {
  const html = standalone();
  assert.ok(html.includes("vec3 crossing("));
  assert.ok(!html.includes("fetch("));
  assert.ok(!html.includes('src="app.mjs"'));
  assert.ok(!html.includes('href="spatial.css"'));
  assert.throws(() => boundedShader("invalid"));
  const plate = readFileSync(new URL("../../giga/plate.frag", import.meta.url), "utf8");
  assert.throws(
    () => boundedShader(plate.replace("void main(){", "void main() {")),
    /shader source has changed/,
  );
  for (const t of [-1, 0.5, NaN, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => phase(t));
  for (const size of [0, -1, 16385])
    assert.throws(() =>
      damage(preset(worlds.mail, "park"), worlds.mail.live, size, 2),
    );
  assert.throws(() => camera(worlds.mail, 1, 1, 0, 20));
  assert.throws(() => sample(4, 2, 4));
});
