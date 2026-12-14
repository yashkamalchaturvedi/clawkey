// Serve the built dist/ the way Netlify will, including the headers in
// dist/_headers. Without those the local preview is more permissive than the
// real site, so a page that works here could still break once published.
//
//   node demo/serve-dist.mjs [port]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, extname, normalize, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const port = Number(process.argv[2] || 7422);

if (!existsSync(root)) {
  console.error(`\n  no dist/ yet. Run ${"node build-static.mjs"} first.\n`);
  process.exit(1);
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

/** Read dist/_headers. Only the "/*" block matters here, which is all we write. */
async function globalHeaders() {
  try {
    const text = await readFile(join(root, "_headers"), "utf8");
    const out = {};
    let inGlobal = false;
    for (const raw of text.split("\n")) {
      const line = raw.trimEnd();
      if (!line.trim()) continue;
      if (!line.startsWith(" ") && !line.startsWith("\t")) {
        inGlobal = line.trim() === "/*";
        continue;
      }
      if (!inGlobal) continue;
      const at = line.indexOf(":");
      if (at > 0) out[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
    return out;
  } catch {
    return {};
  }
}

const extra = await globalHeaders();

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  let path = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  if (path.endsWith("/")) path += "index.html";
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, { ...extra, "content-type": TYPES[extname(path)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("not found");
  }
}).listen(port, "127.0.0.1", () => {
  const applied = Object.keys(extra).length;
  console.log(`\n  dist/ on http://127.0.0.1:${port}`);
  console.log(`  ${applied} header${applied === 1 ? "" : "s"} from dist/_headers applied\n`);
});
