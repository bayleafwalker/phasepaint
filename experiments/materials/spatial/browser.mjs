import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { env } from "node:process";
import { fileURLToPath } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";
import { standalone } from "./build.mjs";

const dist = new URL("./dist/", import.meta.url);
mkdirSync(dist, { recursive: true });
const file = new URL("index.html", dist);
writeFileSync(file, standalone());
const browser = await chromium.launch({
  executablePath: env.TEST_CHROME || undefined,
  args: [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1250, height: 940 },
    reducedMotion: "reduce",
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.context().setOffline(true);
  await page.route(/^https?:/, (route) => {
    errors.push(route.request().url());
    return route.abort();
  });
  await page.addInitScript(() => {
    window.framesRequested = 0;
    const schedule = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      window.framesRequested++;
      return schedule(callback);
    };
  });
  await page.goto(file.href);
  const el = (id) => page.locator("#" + id);
  const text = (id) => el(id).innerText();
  const click = (name) => page.locator('button[value="' + name + '"]').click();
  assert.equal(
    await el("warning").isHidden(),
    true,
    await el("warning").innerText(),
  );
  assert.equal(await text("status"), "Paused");
  assert.equal(await text("draws"), "1");
  await page.screenshot({
    path: fileURLToPath(new URL("mail.png", dist)),
    fullPage: true,
  });
  await el("canvas").click({ position: { x: 510, y: 190 } });
  const pin = await text("pin");
  assert.match(pin, /My pin/);
  await el("plus").click();
  assert.equal(await text("pin"), pin);
  await el("canvas").press("Shift+ArrowLeft");
  assert.equal(await text("pin"), pin);
  await click("park");
  assert.match(await text("pin"), /offscreen/);
  await el("play").click();
  assert.equal(await text("status"), "Parked");
  const parked = await page.evaluate(() => [
    window.framesRequested,
    document.getElementById("draws").textContent,
  ]);
  await page.waitForTimeout(160);
  assert.deepEqual(
    await page.evaluate(() => [
      window.framesRequested,
      document.getElementById("draws").textContent,
    ]),
    parked,
  );
  await click("edge");
  assert.equal(await text("status"), "Rendering");
  await page.waitForFunction(
    (before) =>
      Number(document.getElementById("draws").textContent) > before + 1,
    Number(parked[1]),
    { polling: 100 },
  );
  await el("play").click();
  assert.equal(await text("status"), "Paused");
  assert.ok(+(await el("scrub").inputValue()) > 0);
  await el("tick").fill("5760000000137");
  await el("tick").press("Enter");
  assert.equal(await el("scrub").inputValue(), "137");
  await el("tick").fill("9007199254740992");
  await el("tick").press("Enter");
  assert.match(await text("error"), /whole tick/);
  await el("scene").selectOption("field");
  assert.match(await text("size"), /3,440,000/);
  await click("detail");
  assert.match(await text("pin"), /Far corner/);
  for (const width of [320, 390, 760, 1024]) {
    await page.setViewportSize({ width, height: 820 });
    const result = await page.evaluate(() => [
      document.documentElement.clientWidth,
      document.documentElement.scrollWidth,
    ]);
    assert.deepEqual(result, [width, width]);
  }
  await page.setViewportSize({ width: 360, height: 800 });
  await page.screenshot({
    path: fileURLToPath(new URL("field.png", dist)),
    fullPage: true,
  });
  assert.deepEqual(errors, []);
  console.log(
    "Chromium",
    browser.version(),
    "offline explorer passed. Parked RAF requests and draws stayed unchanged.",
  );
} finally {
  await browser.close();
}
