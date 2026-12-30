import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { exampleCases } from "./cases.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "phasepaint-mev1-"));
const source = join(root, "mev1.c");
const binary = join(temp, "mev1");
const cc = process.env.CC || "cc";

try {
  const compile = spawnSync(cc, ["-std=c99", "-Wall", "-Wextra", "-Werror", "-O2", source, "-o", binary], {
    encoding: "utf8",
  });
  assert.equal(compile.status, 0, compile.stderr || compile.error?.message);
  for (const { runs, payloads } of exampleCases()) {
    for (const [index, run] of runs.entries()) {
      const path = join(temp, `case-${run.initialRules.rate}-${index}.mev1`);
      writeFileSync(path, payloads[index].events);
      const result = spawnSync(binary, [path], { encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      const summary = JSON.parse(result.stdout);
      const events = run.events;
      assert.deepEqual(summary, {
        events: events.length,
        lastTick: events.at(-1).tick,
        firstId: events[0].id,
        lastId: events.at(-1).id,
        arrive: events.filter(event => event.kind === "arrive").length,
        start: events.filter(event => event.kind === "start").length,
        ack: events.filter(event => event.kind === "ack").length,
        dead: events.filter(event => event.kind === "dead").length,
        delay: events.filter(event => event.kind === "delay").length,
        rejoin: events.filter(event => event.kind === "rejoin").length,
      });
    }
  }
  const sourceBytes = Buffer.from(exampleCases()[0].payloads[0].events, "base64");
  for (const [name, mutate] of [
    ["magic", bytes => { bytes[0] ^= 1; return bytes; }],
    ["truncated", bytes => bytes.subarray(0, bytes.length - 1)],
  ]) {
    const path = join(temp, `bad-${name}.mev1`);
    writeFileSync(path, mutate(Buffer.from(sourceBytes)));
    assert.notEqual(spawnSync(binary, [path], { encoding: "utf8" }).status, 0);
  }
  console.log("Independent C99 MEV1 reader matched four exact event streams.");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
