import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { moduleBody, swap, tracePart } from "../offline/parts.mjs";
import { exampleCases } from "./cases.mjs";

const text = path => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");

export function standalone(cases = exampleCases()) {
  const ledgerImport = 'import { HZ, STEP_MS, STEP_TICKS, SIGNALS, openEvents } from "./ledger.mjs";';
  const source = [
    tracePart(path => text("../" + path)),
    moduleBody("ledgerModule", text("ledger.mjs"),
      ["HZ", "STEP_MS", "STEP_TICKS", "SIGNALS", "validateRecipe", "encodeEvents", "openEvents"]),
    moduleBody("comparisonModule", swap(swap(text("comparison.mjs"),
      ledgerImport, "const { HZ, STEP_MS, STEP_TICKS, SIGNALS, openEvents } = ledgerModule;"),
    'import { read } from "../recording/trace.mjs";', "const { read } = traceModule;"),
    ["FORMAT", "openComparison"]),
    swap(swap(text("view.mjs"),
      'import { HZ, STEP_MS, STEP_TICKS, SIGNALS } from "./ledger.mjs";',
      "const { HZ, STEP_MS, STEP_TICKS, SIGNALS } = ledgerModule;"),
    'import { openComparison } from "./comparison.mjs";',
    "const { openComparison } = comparisonModule;"),
  ].join("\n");
  const css = text("style.css");
  if (/<\/script/i.test(source) || /<\/style/i.test(css))
    throw Error("Unexpected closing tag in embedded source");
  const hash = value => createHash("sha256").update(value).digest("base64");
  const csp = "default-src 'none'; script-src 'sha256-" + hash(source) +
    "'; style-src 'sha256-" + hash(css) + "'; base-uri 'none'; form-action 'none'";
  const data = JSON.stringify(cases.map(item => item.data))
    .replaceAll("<", "\\u003c").replaceAll("&", "\\u0026");
  let html = swap(text("index.html"), "<!-- policy -->",
    '<meta http-equiv="Content-Security-Policy" content="' + csp + '">');
  html = swap(html, "<!-- styles -->", "<style>" + css + "</style>");
  html = swap(html, "<!-- data -->", '<script type="application/json" id="examples">' + data + "</script>");
  return swap(html, "<!-- script -->", '<script type="module">' + source + "</script>");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const dir = new URL("dist/", import.meta.url);
  mkdirSync(dir, { recursive: true });
  const cases = exampleCases();
  for (const { data } of cases) {
    writeFileSync(new URL("letter-" + data.focus + ".queue-comparison.json", dir),
      JSON.stringify(data) + "\n");
  }
  const html = standalone(cases);
  const path = new URL("One-tick-later.html", dir);
  writeFileSync(path, html);
  console.log(fileURLToPath(path), Buffer.byteLength(html), "bytes,", gzipSync(html, { level: 9 }).length, "gzip");
}
