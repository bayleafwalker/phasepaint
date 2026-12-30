import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { drawingForEditor, pins, text, waiting } from "./fixture.mjs";

const permittedErrors = /Failed to load resource.*404/;
const inbox = '#sketch [data-id="inbox"]';
const valueSelector = inbox + ' [data-readout="waiting"]';

// Keep each journey in a fresh profile. file:// is disconnected before the
// navigation. The only permitted HTTP endpoint is our temporary loopback site.
export async function visit(browser, work, mode, run) {
  const local = mode === "file";
  const context = await browser.newContext({
    reducedMotion: "reduce",
    offline: local,
    acceptDownloads: true,
    serviceWorkers: "block",
    viewport: { width: 1280, height: 900 },
  });
  const allowed = (url) =>
    local
      ? url.split("#")[0] === work.offlineURL
      : new URL(url).origin === work.origin;
  const errors = [],
    requests = [];
  context.on("request", (request) => {
    requests.push(request.url());
    if (!allowed(request.url()))
      errors.push("Unapproved resource " + request.url());
  });
  await context.route("**/*", (route) =>
    allowed(route.request().url()) ? route.continue() : route.abort(),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (work.fault.mode === "missing" && permittedErrors.test(message.text()))
      return;
    errors.push(message.text());
  });
  page.on("dialog", (dialog) => {
    errors.push("Unexpected dialogue");
    dialog.dismiss();
  });
  try {
    await run(page, requests);
    assert.deepEqual(
      errors,
      [],
      mode + " must open without script or network errors",
    );
    if (local)
      assert.equal(requests.length, 1, "Only the offline HTML may load");
  } catch (error) {
    if (errors.length) console.error(errors);
    throw error;
  } finally {
    await context.close();
  }
}

function item(root, id) {
  return root.locator('[data-id="' + id + '"]');
}
async function labels(root) {
  for (const id of ["inbox", "worker", "delivered", "folio"]) {
    const box = item(root, id).locator("foreignObject div");
    assert.equal(
      await box.textContent(),
      text[id],
      id + " retained the saved text",
    );
    assert.equal(await box.getAttribute("lang"), "fi");
  }
  assert.equal(
    await root.locator("foreignObject b,foreignObject script").count(),
    0,
    "Markup-like text never creates elements",
  );
  assert.equal(
    await item(root, "take").getAttribute("aria-label"),
    text.inbox + " → " + text.worker,
  );
  assert.equal(
    await item(root, "deliver").getAttribute("aria-label"),
    text.worker + " → " + text.delivered,
  );
  return item(root, "take").locator("polyline").first().getAttribute("points");
}

export async function studio(browser, work) {
  let geometry;
  await visit(browser, work, "studio", async (page) => {
    await page.goto(work.origin + "/desk/");
    const draft = drawingForEditor(work.example);
    await page.locator("#file").setInputFiles({
      name: "alkuperäinen.drawing.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(draft)),
    });
    await page.waitForFunction(
      (title) => document.querySelector("#title").value === title,
      text.title,
    );
    for (const id of ["inbox", "worker"]) {
      await page.locator("#pick").selectOption(id);
      await page.locator("#text").fill(text[id]);
      await page.locator("#text").press("Tab");
    }
    await page.locator("#pick").selectOption("inbox");
    assert.equal(await page.locator("#binding").inputValue(), "waiting");
    // Save while the preview is missing. This makes any accidental import
    // of preview state into the talk observable immediately.
    for (const [sample, value] of [
      ["retries", "57"],
      ["valid", "0"],
      ["missing", "Unavailable"],
    ]) {
      await page.locator("#snapshot").selectOption(sample);
      assert.equal(
        await page
          .locator("#picture [data-id=inbox] [data-readout=waiting]")
          .textContent(),
        value,
      );
    }
    geometry = await labels(page.locator("#picture"));
    assert.ok(geometry, "The edited route has geometry");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#save").click(),
    ]);
    assert.match(download.suggestedFilename(), /\.drawing\.json$/);
    await download.saveAs(work.source);
    const saved = JSON.parse(readFileSync(work.source, "utf8"));
    assert.equal(saved.title, text.title);
    assert.ok(
      saved.revision > draft.revision,
      "Studio saved an edited revision",
    );
    const items = [...saved.items, ...saved.cues.flatMap((c) => c.items)];
    const get = (id) => items.find((o) => o.id === id);
    assert.deepEqual(get("inbox").binding, waiting);
    assert.equal(get("inbox").text, text.inbox);
    assert.equal(get("worker").text, text.worker);
    assert.equal(get("folio").text, text.folio);
    assert.equal(
      get("folio").locked,
      true,
      "Studio retains an editor-only lock",
    );
    assert.deepEqual([get("take").from, get("take").to], ["inbox", "worker"]);
    assert.deepEqual(
      [get("rejoin").from, get("rejoin").to],
      ["shelf", "inbox"],
    );
  });
  return geometry;
}

async function current(page, id) {
  await page.waitForFunction(
    (id) =>
      location.hash === "#" + id &&
      document
        .querySelector("#tabs [aria-current=step]")
        ?.getAttribute("href") ===
        "#" + id &&
      document.querySelector("phase-figure")?.getAttribute("view") === id,
    id,
  );
}

async function readout(page, id, value, geometry) {
  await current(page, id);
  const root = page.locator("#sketch"),
    group = page.locator(inbox);
  await page.locator("#drawing-panel").waitFor({ state: "visible" });
  await page.waitForFunction(
    ([selector, expected]) =>
      document.querySelector(selector)?.textContent === expected,
    [valueSelector, String(value)],
  );
  const number = page.locator(valueSelector);
  assert.equal(await number.count(), 1, "One waiting readout");
  assert.ok(await number.isVisible(), "Signal state is visible");
  assert.equal(await group.getAttribute("data-signal"), "waiting");
  assert.equal(
    await group.getAttribute("data-available"),
    String(value !== "Unavailable"),
  );
  const accessible = await group.getAttribute("aria-label");
  for (const token of [text.inbox, "waiting", String(value), "messages"])
    assert.ok(accessible.includes(token), accessible);
  assert.equal(
    await labels(root),
    geometry,
    "Link endpoints match the saved Studio drawing",
  );
  const retry = pins[id].drawing === "retry";
  assert.equal(
    await item(root, "rejoin").count(),
    retry ? 1 : 0,
    "Correct cue-local route",
  );
  if (retry)
    assert.equal(
      await item(root, "rejoin").getAttribute("aria-label"),
      text.shelf + " → " + text.inbox,
    );
  const visibleHeading = {
    normal: "heading-1",
    retry: "heading-2",
    drain: "heading-3",
  }[pins[id].drawing];
  assert.ok(
    await item(root, visibleHeading).isVisible(),
    "The correct drawing layer is on screen",
  );
}

async function pin(page, id, geometry) {
  await readout(page, id, pins[id].waiting, geometry);
  assert.equal(
    +(await page.locator("#route-time").inputValue()),
    pins[id].at,
    "Absolute cue pin",
  );
}
const tab = (page, id) => page.locator('#tabs a[href="#' + id + '"]').click();

async function figure(page, id, count, ms) {
  await current(page, id);
  const element = page.locator("phase-figure");
  await element.locator(".wait dd").waitFor({ state: "visible" });
  assert.equal(await element.locator(".wait dd").textContent(), String(count));
  assert.equal(await element.evaluate((el) => el.positionMs), ms);
}
async function fits(page) {
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 890 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Drawing panel fits at " + width + " px",
    );
    const number = await page.locator(valueSelector).boundingBox();
    assert.ok(
      number?.width > 0 && number.x >= 0 && number.x + number.width <= width,
      "Readout stays visible at " + width + " px",
    );
  }
}

export async function presentation(browser, work, mode, geometry, entry) {
  await visit(browser, work, mode, async (page, requests) => {
    const address =
      mode === "file" ? work.offlineURL : work.origin + "/materials/";
    await page.goto(address + "#" + entry);
    await figure(page, entry, pins[entry].waiting, pins[entry].at);
    await page.locator("#drawing").click();
    await pin(page, entry, geometry);
    if (entry === "one-try") return;
    await fits(page);
    const range = page.locator("#route-time");
    await range.press("End");
    await readout(page, "retries", 0, geometry);
    assert.equal(await range.inputValue(), "17000", "The final sample is 17 s");
    await page.locator("#counts").click();
    await figure(page, "retries", 0, 17000);
    assert.deepEqual(await page.locator("phase-figure dd").allTextContents(), [
      "900",
      "0",
      "0",
      "0",
      "810",
      "90",
    ]);
    await page.locator("#drawing").click();
    await readout(page, "retries", 0, geometry);
    await page.locator("#route-reset").click();
    await pin(page, "retries", geometry);
    // An arrow belongs to the range when focused. Outside it the same key
    // navigates the talk, even with the route still visible.
    await range.press("ArrowRight");
    assert.equal(await range.inputValue(), "10100");
    await current(page, "retries");
    await page.locator("#heading").click();
    await page.keyboard.press("ArrowRight");
    await pin(page, "one-try", geometry);
    await page.locator("#prev").click();
    await pin(page, "retries", geometry);
    await page.locator("#next").click();
    await pin(page, "one-try", geometry);
    await page.locator("#prepare").click();
    const ready =
      mode === "file"
        ? "All recordings verified"
        : "All views ready in this tab";
    await page.getByText(ready, { exact: true }).waitFor();
    await page.context().setOffline(true);
    const before = requests.length;
    for (const id of Object.keys(pins)) {
      await tab(page, id);
      await pin(page, id, geometry);
    }
    assert.deepEqual(
      requests.slice(before),
      [],
      "No transport after preparation",
    );
  });
}

export async function missingData(browser, work, geometry, mode) {
  work.fault.mode = mode;
  work.fault.hits = 0;
  try {
    await visit(browser, work, "web", async (page) => {
      const first = mode === "missing" ? "retries" : "one-try";
      await page.goto(work.origin + "/materials/#" + first);
      await page.locator("#drawing").click();
      if (first === "one-try") {
        await pin(page, first, geometry);
        await tab(page, "retries");
      }
      await page.waitForFunction(() =>
        document
          .querySelector("phase-figure")
          ?.shadowRoot?.textContent.includes("could not be verified"),
      );
      await readout(page, "retries", "Unavailable", geometry);
      assert.ok(
        work.fault.hits > 0,
        "Injected recording failure reached the browser",
      );
      await fits(page);
      work.fault.mode = null;
      await tab(page, "one-try");
      await pin(page, "one-try", geometry);
      await tab(page, "retries");
      await pin(page, "retries", geometry);
    });
  } finally {
    work.fault.mode = null;
  }
}

// Hold the old cue's response until the presenter has already moved back.
// A late async completion must respect the current cue and its selected layer.
export async function lateResponse(browser, work, geometry) {
  await visit(browser, work, "web", async (page) => {
    const url = work.origin + "/materials/runs/retries.frames";
    const gate = Promise.withResolvers();
    await page.route(
      url,
      async (route) => {
        await gate.promise;
        await route.continue();
      },
      { times: 1 },
    );
    await page.goto(work.origin + "/materials/#one-try");
    await page.locator("#drawing").click();
    await pin(page, "one-try", geometry);
    try {
      await Promise.all([page.waitForRequest(url), tab(page, "retries")]);
      await current(page, "retries");
      await tab(page, "one-try");
      await pin(page, "one-try", geometry);
      const response = page.waitForResponse(url);
      gate.resolve();
      await (await response).finished();
      await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      );
      await pin(page, "one-try", geometry);
      await tab(page, "retries");
      await pin(page, "retries", geometry);
    } finally {
      gate.resolve();
    }
  });
}
