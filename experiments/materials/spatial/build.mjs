import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { argv } from "node:process";
import { gzipSync } from "node:zlib";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
export function standalone() {
  const strip = (code) =>
    code.replace(
      /^import\s+\{[^}]+\}\s+from\s+"\.\/(world|gpu)\.mjs";\s*/gm,
      "",
    );
  const plate = read("../../giga/plate.frag");
  const app = strip(read("app.mjs")).replace(
    /const load\s*=[\s\S]*?async function openStudy\(/,
    () =>
      `const load=async()=>${JSON.stringify(plate)};\nasync function openStudy(`,
  );
  const source = [read("world.mjs"), strip(read("gpu.mjs")), app].join("\n");
  const css = read("spatial.css");
  if (/<\/script|\bfetch\(|^import\s/m.test(source) || /<\/style/i.test(css))
    throw Error("Unexpected spatial input");
  return read("index.html")
    .replace(
      /<link rel="stylesheet" href="spatial.css"\s*\/?>/,
      () => "<style>" + css + "</style>",
    )
    .replace(
      '<script type="module" src="app.mjs"></script>',
      () => '<script type="module">' + source + "</script>",
    );
}
if (argv[1] && pathToFileURL(resolve(argv[1])).href === import.meta.url) {
  mkdirSync(new URL("dist/", import.meta.url), { recursive: true });
  const html = standalone();
  writeFileSync(new URL("dist/index.html", import.meta.url), html);
  console.log(
    "dist/index.html",
    Buffer.byteLength(html),
    "bytes",
    gzipSync(html).length,
    "gzip",
  );
}
