import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { resolve } from "node:path";
import { argv } from "node:process";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
export function standalone() {
  const model = read("model.mjs");
  const css = read("study.css");
  const app = read("study.mjs");
  const start = /^import \{[^}]+\} from "\.\/model\.mjs";\s*/;
  if (!start.test(app)) throw Error("Unexpected study imports");
  const source = model + "\n" + app.replace(start, "");
  if (/<\/script/i.test(source) || /<\/style/i.test(css))
    throw Error("Unexpected closing tag");
  const html = read("index.html")
    .replace(
      /<link rel="stylesheet" href="study.css"\s*\/?>/,
      () => "<style>" + css + "</style>",
    )
    .replace(
      '<script type="module" src="study.mjs"></script>',
      () => '<script type="module">' + source + "</script>",
    );
  if (html.includes("study.css") || html.includes("study.mjs"))
    throw Error("Unbundled reference");
  return html;
}

if (argv[1] && pathToFileURL(resolve(argv[1])).href === import.meta.url) {
  const out = new URL("dist/", import.meta.url);
  mkdirSync(out, { recursive: true });
  const html = standalone();
  writeFileSync(new URL("index.html", out), html);
  console.log(
    fileURLToPath(out) + "index.html",
    Buffer.byteLength(html),
    "bytes,",
    gzipSync(html).length,
    "gzip",
  );
}
