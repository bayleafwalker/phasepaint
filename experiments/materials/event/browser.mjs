import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { standalone } from "./build.mjs";

const temp = mkdtempSync(join(tmpdir(), "phasepaint-event-browser-"));
const file = join(temp, "One-tick-later.html");
writeFileSync(file, standalone());
const expectedRequest = pathToFileURL(file).href;
const path = process.env.TEST_CHROME || process.env.CHROME;
let browser;
try {
  browser = await chromium.launch(path ? { executablePath: path } : {});
  const context = await browser.newContext({
    viewport: { width: 360, height: 900 }, offline: true,
    acceptDownloads: true, serviceWorkers: "block",
  });
  const requests = [];
  context.on("request", event => requests.push(event.url()));
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on("pageerror", error => errors.push(String(error)));
  page.on("console", error => {
    if (error.type() === "error") errors.push(error.text());
  });
  const read = id => page.locator("#" + id).textContent();
  await page.goto(expectedRequest);
  await page.locator("#headline").getByText(/Event 38 first differs/, { exact: false }).waitFor();
  assert.match(await read("event-a"), /Tick 540.*#10.*dead-letter queue/);
  assert.match(await read("event-b"), /Tick 540.*#10.*retry delay/);
  assert.match(await read("first-sample"), /at 200 ms/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
  await page.getByRole("button", { name: "Previous event", exact: true }).click();
  assert.match(await read("position"), /^Event 37 /);
  assert.equal(await read("event-a"), await read("event-b"));
  await page.getByRole("button", { name: "Next event", exact: true }).click();
  assert.match(await read("position"), /^Event 38 /);

  await page.getByLabel("Comparison", { exact: true }).selectOption("1");
  assert.match(await read("event-a"), /Tick 19820.*Delivered/);
  assert.match(await read("event-b"), /Tick 19820.*dead-letter queue/);
  assert.match(await read("first-sample"), /at 5600 ms/);
  await page.getByLabel("Exact tick", { exact: true }).fill("19820");
  await page.getByLabel("Exact tick", { exact: true }).press("Enter");
  assert.match(await read("position"), /through tick 19820/);
  assert.match(await read("caption-a"), /sample at 5500 ms/);
  await page.getByRole("button", { name: "Go to first differing sample" }).click();
  assert.match(await read("position"), /through tick 20160/);
  assert.equal(await page.locator("#counts-a tr").nth(4).textContent(), "Delivered330330");
  assert.equal(await page.locator("#counts-b tr").nth(4).textContent(), "Delivered329329");
  await page.getByRole("button", { name: "Go to first differing event" }).click();
  assert.match(await read("position"), /^Event 1591 /);
  await page.locator("#trail-title-b").click();
  await page.locator("#trail-b button").last().click();
  assert.match(await read("position"), /^Event 1591 /);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save comparison JSON" }).click();
  const saved = await download;
  const savedPath = join(temp, saved.suggestedFilename());
  await saved.saveAs(savedPath);
  assert.equal(JSON.parse(readFileSync(savedPath)).focus, 357);
  await page.getByLabel("Comparison", { exact: true }).selectOption("0");
  await page.getByLabel("Open saved comparison").setInputFiles(savedPath);
  await page.getByRole("status").filter({ hasText: "Comparison opened for letter #357." }).waitFor();
  assert.match(await read("event-b"), /Tick 19820.*dead-letter queue/);
  await page.getByLabel("Open saved comparison").setInputFiles({
    name: "bad.queue-comparison.json", mimeType: "application/json", buffer: Buffer.from("{"),
  });
  await page.getByRole("status").filter({ hasText: "Comparison could not open." }).waitFor();
  assert.match(await read("event-b"), /Tick 19820.*dead-letter queue/);
  assert.deepEqual(requests, [expectedRequest]);
  assert.deepEqual(errors, []);
  console.log("Offline event comparison passed. One local document, no requests beyond it.");
} finally {
  await browser?.close();
  rmSync(temp, { recursive: true, force: true });
}
