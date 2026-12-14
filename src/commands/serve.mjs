// clawkey serve: a local dashboard for the same vault folder the CLI manages.
//
// Binds to 127.0.0.1 only, and every /api call must carry a token printed at
// startup, so another process on the machine cannot drive it by guessing the
// port. Secret values cross the wire only in response to an explicit reveal.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { getContext, ClawkeyError } from "../client.mjs";
import { demoBackend, liveBackend, newToken, takeTrace } from "../backend.mjs";
import { c, sym } from "../ui.mjs";

const WEB_ROOT = fileURLToPath(new URL("../../web/", import.meta.url));

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const json = (res, status, body) => {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
  });
  res.end(payload);
};

async function readBody(req, limit = 1 << 20) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new ClawkeyError("request too large", 413);
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ClawkeyError("body is not valid JSON");
  }
}

const stripAnsi = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, "");

export async function serve(_ctx, args) {
  const demo = Boolean(args.flags.demo);
  const port = Number(args.flags.port ?? 7420);
  const host = "127.0.0.1";
  const token = newToken();

  // In live mode the credentials must exist before the server starts, so the
  // failure shows up in the terminal rather than in the browser.
  const backend = demo ? demoBackend() : liveBackend(getContext());
  if (!demo) await backend.state();

  const allowedHosts = new Set([`${host}:${port}`, `localhost:${port}`, `[::1]:${port}`]);

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://${host}:${port}`);

    // Only this machine's own pages may talk to the API.
    if (!allowedHosts.has(req.headers.host ?? "")) {
      json(res, 403, { error: "unexpected Host header" });
      return;
    }
    const origin = req.headers.origin;
    if (origin && !allowedHosts.has(new URL(origin).host)) {
      json(res, 403, { error: "cross-origin request refused" });
      return;
    }

    if (url.pathname.startsWith("/api/")) {
      if ((req.headers["x-clawkey-token"] ?? url.searchParams.get("t")) !== token) {
        json(res, 401, { error: "bad or missing token. Open the URL clawkey printed" });
        return;
      }
      try {
        await handleApi(backend, req, res, url);
      } catch (err) {
        const status = err instanceof ClawkeyError ? err.status : 500;
        json(res, status, { error: stripAnsi(err?.message ?? "unknown error") });
      }
      return;
    }

    await serveStatic(req, res, url);
  });

  server.listen(port, host, () => {
    const link = `http://${host}:${port}/?t=${token}`;
    console.log(`\n  ${c.green(sym.lock)} clawkey dashboard${demo ? c.yellow("  [demo data, not your vault]") : ""}`);
    console.log(`  ${c.dim("open")}  ${c.cyan(link)}`);
    console.log(`  ${c.dim(demo ? "nothing here touches 1Claw" : "serving your real vault folder")} ${c.dim("· ctrl-c to stop")}\n`);
    if (args.flags.open) spawn("open", [link], { stdio: "ignore", detached: true }).unref();
  });

  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error(`\n  ${c.red(sym.bad)} port ${port} is busy. Try ${c.cyan(`clawkey serve --port ${port + 1}`)}\n`);
      process.exit(1);
    }
    throw err;
  });
}

async function handleApi(backend, req, res, url) {
  const route = url.pathname.slice("/api/".length);
  const name = url.searchParams.get("name") ?? undefined;

  if (req.method === "GET" && route === "state") return json(res, 200, await backend.state());
  if (req.method === "GET" && route === "health") return json(res, 200, await backend.health());
  if (req.method === "GET" && route === "history") {
    if (!name) throw new ClawkeyError("name is required");
    const versions = await backend.history(name);
    return json(res, 200, { name, versions, trace: takeTrace() });
  }
  if (req.method === "POST") {
    const body = await readBody(req);
    switch (route) {
      case "add":
        return json(res, 200, await backend.add(body));
      case "rotate":
        return json(res, 200, await backend.rotate(body));
      case "reveal":
        if (!body.name) throw new ClawkeyError("name is required");
        return json(res, 200, await backend.reveal(body.name, body.version));
      case "disable":
        return json(res, 200, await backend.disable(body.name, body.version));
      case "remove":
        if (body.confirm !== body.name) throw new ClawkeyError("type the name to confirm deletion");
        return json(res, 200, await backend.remove(body.name));
      case "reset":
        if (!backend.reset) throw new ClawkeyError("only demo mode can be reset", 409);
        backend.reset();
        return json(res, 200, { ok: true });
      default:
        break;
    }
  }
  throw new ClawkeyError(`no such endpoint: ${req.method} /api/${route}`, 404);
}

async function serveStatic(req, res, url) {
  const requested = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  const file = join(WEB_ROOT, normalize(requested).replace(/^(\.\.[/\\])+/, ""));
  if (!file.startsWith(WEB_ROOT) || !existsSync(file)) {
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
    return;
  }
  const body = await readFile(file);
  res.writeHead(200, {
    "content-type": TYPES[extname(file)] ?? "application/octet-stream",
    "content-length": body.length,
    "cache-control": "no-store",
    "content-security-policy":
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'",
    "referrer-policy": "no-referrer",
  });
  res.end(body);
}
