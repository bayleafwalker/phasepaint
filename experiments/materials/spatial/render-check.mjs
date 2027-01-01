import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { env } from "node:process";
import { strict as assert } from "node:assert";
import { browserOptions, matchDevice } from "./device-check.mjs";
const browser = await chromium.launch(browserOptions(env));
try {
  const page = await browser.newPage();
  const base = "https://spatial.test/";
  await page.route("**/*", (route) => {
    const f = route.request().url().slice(base.length);
    if (f === "")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Probe</title>",
      });
    if (!["world.mjs", "gpu.mjs"].includes(f)) return route.abort();
    return route.fulfill({
      contentType: "text/javascript",
      body: readFileSync(new URL(f, import.meta.url)),
    });
  });
  await page.goto(base);
  const plate = readFileSync(
    new URL("../../giga/plate.frag", import.meta.url),
    "utf8",
  );
  const results = await page.evaluate(async (plate) => {
    const { worlds, preset, camera } = await import("./world.mjs");
    const { createRenderer } = await import("./gpu.mjs");
    function make() {
      const canvas = document.createElement("canvas");
      canvas.width = 192;
      canvas.height = 80;
      return { device: createRenderer(canvas, plate), canvas };
    }
    const a = make(),
      b = make();
    const gl = a.canvas.getContext("webgl2");
    const driver = gl.getParameter(
      gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL,
    );
    const rows = [];
    let frames = 0,
      bytes = 0;
    function compare(world, view, tick) {
      const action = a.device.draw(world, view, tick);
      b.device.draw(world, view, tick, true);
      const left = a.device.pixels(),
        right = b.device.pixels();
      if (left.some((n, i) => n !== right[i]))
        throw Error(
          "Readback mismatch at " +
            JSON.stringify({ world: world.id, view, tick, action }),
        );
      frames++;
      bytes += left.length;
      return right;
    }
    for (const world of Object.values(worlds)) {
      for (const name of ["park", "edge", "active", "crossing"]) {
        const edge = preset(world, "edge");
        const parked = preset(world, "park");
        let view = name === "crossing" ? parked : preset(world, name);
        const first = compare(world, view, 0);
        const initial = { ...a.device.stats },
          reference = { ...b.device.stats };
        let changed = 0;
        for (let i = 1; i <= 24; i++) {
          if (name === "crossing") view = i <= 6 || i > 18 ? parked : edge;
          const values = compare(world, view, i * 211);
          if (values.some((n, i) => n !== first[i])) changed++;
        }
        rows.push({
          world: world.id,
          name,
          changed,
          draws: a.device.stats.draws - initial.draws,
          pixels: a.device.stats.pixels - initial.pixels,
          control: b.device.stats.draws - reference.draws,
          controlPixels: b.device.stats.pixels - reference.pixels,
        });
      }
      const view = preset(world, "active");
      const first = compare(world, view, 137);
      compare(world, view, 4991);
      const again = compare(world, view, 137 + 5760 * 1000000000);
      if (again.some((n, i) => n !== first[i]))
        throw Error("Direct seek failed");
      for (const [w, h] of [
        [1, 1],
        [9, 5],
        [193, 81],
        [192, 80],
      ]) {
        for (const target of [a, b]) {
          target.canvas.width = w;
          target.canvas.height = h;
        }
        compare(world, preset(world, "overview"), 901);
        compare(world, camera(world, world.w - 17, world.h - 9, 17, 9), 415);
        compare(world, preset(world, "active"), 1920);
      }
    }
    // Independently compare samples of a 3440-wide view against individual
    // world cells. The naive 32-bit centre product would overflow here.
    const world = worlds.field,
      wide = preset(world, "overview");
    a.canvas.width = 3440;
    a.canvas.height = 3;
    b.canvas.width = 1;
    b.canvas.height = 1;
    a.device.draw(world, wide, 3580, true);
    const all = a.device.pixels();
    let direct = 0;
    for (const x of [0, 312, 313, 1250, 2200, 3417, 3439])
      for (const y of [0, 1, 2]) {
        const cell = (i, span, count) =>
          Number(((2n * BigInt(i) + 1n) * BigInt(span)) / (2n * BigInt(count)));
        const view = camera(
          world,
          cell(x, world.w, 3440),
          cell(y, world.h, 3),
          1,
          1,
        );
        b.device.draw(world, view, 3580, true);
        const pixel = b.device.pixels();
        const offset = 4 * ((2 - y) * 3440 + x);
        if (pixel.some((v, i) => all[offset + i] !== v))
          throw Error("Wide-view coordinate mismatch at " + x + "," + y);
        direct++;
      }
    return { driver, frames, bytes, rows, direct };
  }, plate);
  if (env.PP_MATCH_GPU !== undefined) matchDevice(env.PP_MATCH_GPU, results.driver);
  console.log(browser.version(), JSON.stringify(results, null, 2));
  for (const row of results.rows) {
    assert.equal(row.control, 24);
    assert.equal(row.controlPixels, 24 * 192 * 80);
    if (row.name === "park") {
      assert.equal(row.draws, 0);
      assert.equal(row.changed, 0);
    } else {
      assert.ok(row.changed > 0, "A frozen image should fail the motion check");
      assert.equal(row.draws, row.name === "crossing" ? 13 : 24);
      assert.ok(row.pixels < row.controlPixels);
    }
  }
} finally {
  await browser.close();
}
