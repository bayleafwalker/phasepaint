import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { env } from "node:process";
import { standalone } from "./build.mjs";

const dist = new URL("./dist/", import.meta.url);
mkdirSync(dist, { recursive: true });
const offline = new URL("index.html", dist);
writeFileSync(offline, standalone());
const origin = "https://queue.test/";
const files = new Map([
  ["index.html", "text/html"],
  ["study.mjs", "text/javascript"],
  ["study.css", "text/css"],
  ["model.mjs", "text/javascript"],
]);
const browser = await chromium.launch(
  env.TEST_CHROME ? { executablePath: env.TEST_CHROME } : {},
);
const checked = [];
try {
  for (const [name, url, width] of [
    ["modular", origin + "index.html", 1280],
    ["offline", offline.href, 360],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors = [],
      requested = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    // No HTTP connection is opened. Resolve the modular build from the four
    // declared source files and reject every other remote request.
    await context.route(/^https?:/, (route) => {
      const target = route.request().url();
      const file = target.slice(origin.length);
      requested.push(target);
      if (name === "modular" && target.startsWith(origin) && files.has(file)) {
        return route.fulfill({
          body: readFileSync(new URL(file, import.meta.url)),
          contentType: files.get(file) + "; charset=utf-8",
        });
      }
      errors.push("Unexpected network request " + target);
      return route.abort();
    });
    if (name === "offline") await context.setOffline(true);
    await page.goto(url);
    await context.setOffline(true);
    const get = (id) => page.locator("#" + id);
    const text = async (id) => await get(id).innerText();
    const click = async (id) => await get(id).click();
    assert.equal(
      await text("finding"),
      "176 fewer attempts, 13 fewer successes.",
    );
    assert.match(await text("story"), /#357.*6\.889 s.*5\.506 s/);
    assert.equal(await text("play"), "Play");
    assert.equal(await text("time"), "10.000 s");
    assert.equal(
      await page.locator("#counts tr").nth(1).innerText(),
      "Waiting\t189\t112",
    );
    assert.match(await text("totals"), /1,244.*1,068/);
    await page.screenshot({
      path: fileURLToPath(new URL(name + ".png", dist)),
      fullPage: true,
    });
    await click("split");
    assert.equal(await text("time"), "0.150 s");
    assert.equal(await get("message").inputValue(), "10");
    assert.match(await text("story"), /#10 is permanently invalid/);
    assert.equal(await page.locator(".event[aria-current=true]").count(), 2);
    await page.locator(".trail.alt .event").last().click();
    assert.equal(await text("time"), "0.150 s");
    await page.getByRole("button", { name: "Recovered #372" }).click();
    await page.locator(".trail.alt .event").last().click();
    assert.equal(await text("time"), "6.017 s");
    await click("recover");
    await click("fork");
    assert.match(await text("difference"), /Classification begins at 6\.000 s/);
    await click("fork");
    assert.match(await text("difference"), /At 0\.150 s/);
    await click("close");
    assert.equal(await text("time"), "10.000 s");
    await get("clock").press("ArrowLeft");
    assert.equal(await text("time"), "9.900 s");
    await click("play");
    await page.waitForFunction(
      () => +document.getElementById("clock").value > 36000,
    );
    await click("play");
    assert.equal(await text("play"), "Play");
    await click("drain");
    assert.equal(await text("time"), "13.039 s");
    await get("outage").uncheck();
    assert.equal(
      await text("finding"),
      "180 fewer attempts, the same number of successes.",
    );
    await get("limit").selectOption("1");
    assert.equal(await get("split").isDisabled(), true);
    await get("limit").selectOption("2");
    await get("rate").selectOption("120");
    await get("outage").check();
    await get("message").fill("372");
    await get("message").press("Enter");
    assert.match(await text("story"), /before the outage/);
    await get("shared").check();
    await get("metric").selectOption("B");
    await page.getByRole("button", { name: "Shared #B1" }).click();
    assert.match(await text("story"), /shares capacity/);
    assert.match(await text("counts"), /Waiting in B/);
    await get("message").fill("B999");
    await get("message").press("Enter");
    assert.match(await text("invalid"), /B1 to B180/);
    await get("message").fill("b180");
    await get("message").press("Enter");
    assert.equal(await text("invalid"), "");
    for (const viewport of [320, 390, 740, 768, 920, 1280]) {
      await page.setViewportSize({ width: viewport, height: 900 });
      const { viewportWidth, overflow } = await page.evaluate(() => ({
        viewportWidth: document.documentElement.clientWidth,
        overflow:
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      }));
      assert.equal(overflow, 0, "layout at " + viewportWidth + " px");
    }
    await click("reset-rules");
    assert.equal(await text("time"), "10.000 s");
    assert.equal(
      await text("finding"),
      "176 fewer attempts, 13 fewer successes.",
    );
    assert.equal(await get("metric").inputValue(), "1");
    assert.deepEqual(errors, []);
    assert.equal(requested.length, name === "modular" ? 4 : 0);
    checked.push({ name, resources: requested.length });
    await context.close();
  }
  console.log(
    "Chromium",
    browser.version(),
    checked,
    "passed. No outbound traffic.",
  );
} finally {
  await browser.close();
}
