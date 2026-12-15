// Serve the built dist/ the way Netlify will, including the headers in
// dist/_headers. Without those the local preview is more permissive than the
// real site, so a page that works here could still break once published.
//
// With --api it also mounts netlify/functions/api.mjs at /api/*, so the live
// build can be exercised end to end before it is deployed. That needs the same
// environment variables the deployment needs; it reads none of them itself.
//
//   node demo/serve-dist.mjs [port] [--dir dist-live] [--api]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, extname, normalize, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const dirArg = args.indexOf("--dir");
const root = join(here, "..", dirArg === -1 ? "dist" : args[dirArg + 1]);
const port = Number(args.find((a) => /^\d+$/.test(a)) || 7422);
const withApi = args.includes("--api");

const apiHandler = withApi
  ? (await import(join(here, "..", "netlify", "functions", "api.mjs"))).default
  : null;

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

  if (apiHandler && pathname.startsWith("/api/")) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = new Request(`http://127.0.0.1:${port}${req.url}`, {
      method: req.method,
      headers: req.headers,
      body: chunks.length ? Buffer.concat(chunks) : undefined,
    });
    const answer = await apiHandler(request);
    // Secure cookies are dropped by browsers on plain http, so the preview
    // keeps everything else about the cookie and lets this one through.
    const headers = {};
    for (const [k, v] of answer.headers) headers[k] = k === "set-cookie" ? v.replace("; Secure", "") : v;
    res.writeHead(answer.status, headers);
    res.end(Buffer.from(await answer.arrayBuffer()));
    return;
  }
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
