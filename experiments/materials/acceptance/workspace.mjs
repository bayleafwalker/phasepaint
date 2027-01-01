import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
} from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve, sep } from "node:path";
import { execPath } from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(here, "../../..");
const folder = "experiments/materials";
const mime = {
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".html": "text/html; charset=utf-8",
  ".json": "application/json",
  ".wasm": "application/wasm",
};

export function copyInputs(dest) {
  function copy(name) {
    const target = join(dest, name);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(root, name), target);
  }
  for (const name of [
    "LICENSE",
    "BLOOD-LICENSE.txt",
    "experiments/living/lifeblood/program.mjs",
    "experiments/living/lifeblood/life.wasm",
    "experiments/living/lifeblood/programs/north-mole.qfp.gz",
    "experiments/living/lifeblood/programs/reed-light.qfp.gz",
    "experiments/living/ferry/last-ferry.qfp.gz",
  ])
    copy(name);
  // Only code and publication inputs. In particular, never copy or clear
  // any existing dist/, out/, saved drawing or generated offline file.
  for (const sub of ["", "host", "recording", "studio", "offline", "queue"]) {
    const path = join(folder, sub);
    for (const entry of readdirSync(join(root, path), {
      withFileTypes: true,
    })) {
      if (
        entry.isFile() &&
        (/\.(mjs|css|html)$/.test(entry.name) || entry.name === "talk.json")
      )
        copy(join(path, entry.name));
    }
  }
}

export async function workspace() {
  const temp = mkdtempSync(join(here, ".run-"));
  const cwd = join(temp, folder);
  const edition = join(cwd, "dist");
  const source = join(temp, "Työ – yöposti.drawing.json");
  const portable = join(temp, "Esitys", "Yöposti Turussa.html");
  const offlineURL = pathToFileURL(portable).href;
  const fault = { mode: null, hits: 0 };
  const server = createServer((req, res) => {
    const send = (status, bytes = Buffer.alloc(0)) => {
      res.writeHead(status);
      res.end(bytes);
    };
    try {
      let name = new URL(req.url, "http://127.0.0.1").pathname;
      if (name === "/favicon.ico") return send(204);
      if (name.endsWith("/")) name += "index.html";
      const directory = name.startsWith("/desk/")
        ? join(cwd, "studio")
        : ["/host/capture.mjs", "/host/signals.mjs", "/recording/trace.mjs"].includes(name)
          ? cwd
          : edition;
      const local = name.replace(/^\/desk\//, "/");
      const path = resolve(directory, "." + local);
      if (
        !path.startsWith(directory + sep) ||
        !statSync(path, { throwIfNoEntry: false })?.isFile()
      )
        return send(404);
      res.setHeader(
        "Content-Type",
        mime[extname(path)] || "application/octet-stream",
      );
      res.setHeader("Cache-Control", "no-store");
      if (name === "/materials/runs/retries.frames" && fault.mode) {
        fault.hits++;
        if (fault.mode === "missing") return send(404);
        if (fault.mode === "short")
          return send(200, readFileSync(path).subarray(0, 9));
        if (fault.mode === "imbalance") {
          // MTS1 first restart row remains structurally valid but violates
          // conservation. Only the response copy changes, never the file.
          const trace = readFileSync(path);
          const first = trace.readUInt32LE(16);
          trace.writeUInt32LE(trace.readUInt32LE(first) + 1, first);
          return send(200, trace);
        }
      }
      send(200, readFileSync(path));
    } catch {
      send(500);
    }
  });
  async function close() {
    if (server.listening) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    rmSync(temp, { force: true, recursive: true });
  }
  try {
    copyInputs(temp);
    await new Promise((ok, fail) => {
      server.once("error", fail);
      server.listen(0, "127.0.0.1", ok);
    });
    const origin = "http://127.0.0.1:" + server.address().port;
    const { example } = await import(
      pathToFileURL(join(cwd, "studio/example.mjs")).href
    );
    function publish() {
      const before = readFileSync(source);
      execFileSync(execPath, ["publish.mjs", "--drawing=" + source], {
        cwd,
        timeout: 30000,
      });
      execFileSync(execPath, ["offline/bundle.mjs"], { cwd, timeout: 30000 });
      if (!before.equals(readFileSync(source)))
        throw Error("Publisher changed the editable source");
      mkdirSync(dirname(portable));
      copyFileSync(join(cwd, "offline/out/Letters-after-dark.html"), portable);
      const exported = readFileSync(portable);
      const generated = join(edition, "materials", "Letters-after-dark.html");
      assert.ok(
        exported.equals(readFileSync(generated)),
        "Download and command-line export agree",
      );
      assert.ok(
        !exported.includes(source),
        "A machine-specific source path must not enter the portable talk",
      );
      const dataPath = join(edition, "materials", "studio", "drawing.json");
      const published = readFileSync(dataPath);
      const draft = JSON.parse(before);
      const publicCopy = JSON.parse(
        JSON.stringify(draft, (key, value) =>
          key === "locked" ? undefined : value,
        ),
      );
      assert.deepEqual(
        JSON.parse(published),
        publicCopy,
        "Published data keeps the authored labels and drops editor locks",
      );
      const invalid = join(temp, "invalid-unit.json");
      draft.items.find((item) => item.id === "inbox").binding.unit = "workers";
      writeFileSync(invalid, JSON.stringify(draft));
      const rejected = spawnSync(
        execPath,
        ["publish.mjs", "--drawing=" + invalid],
        { cwd, timeout: 30000, encoding: "utf8" },
      );
      assert.equal(
        rejected.status,
        1,
        "Publisher must reject a waiting count measured in workers",
      );
      assert.match(rejected.stderr, /queue signal|matching unit/i);
      assert.ok(
        published.equals(readFileSync(dataPath)) &&
          exported.equals(readFileSync(generated)),
        "An invalid source must leave the working edition usable",
      );
      // Break a late build dependency after the drawing has passed validation.
      const host = join(cwd, "host", "talk.mjs");
      const originalHost = readFileSync(host);
      try {
        writeFileSync(host, "// changed host, unable to assemble the offline edition");
        const broken = spawnSync(execPath, ["publish.mjs"], { cwd, encoding: "utf8", timeout: 30000 });
        assert.equal(broken.status, 1);
        assert.match(broken.stderr, /Changed host fragment/);
        assert.ok(published.equals(readFileSync(dataPath)) && exported.equals(readFileSync(generated)),
          "A late bundling failure must leave the entire prior edition in place");
      } finally {
        writeFileSync(host, originalHost);
      }
      const unsafe = spawnSync(execPath, ["publish.mjs", "--drawing=" + dataPath],
        { cwd, encoding: "utf8", timeout: 30000 });
      assert.equal(unsafe.status, 1);
      assert.match(unsafe.stderr, /outside dist/);
      assert.ok(published.equals(readFileSync(dataPath)));
      return exported.length;
    }
    return { origin, offlineURL, example, source, publish, fault, close };
  } catch (error) {
    await close();
    throw error;
  }
}
