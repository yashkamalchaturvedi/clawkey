// The hosted demo's "server": the same demoBackend the CLI serves, running in
// the page. Mirrors the routes in src/commands/serve.mjs so web/app.js cannot
// tell the difference. No network, no credentials, nothing to leak.

import { demoBackend } from "./demo.mjs";
import { takeTrace } from "./shape.mjs";
import { ClawkeyError } from "./errors.mjs";

const backend = demoBackend();

function ok(data) {
  return { ok: true, status: 200, data };
}

export async function localCall(path, { method = "GET", body } = {}) {
  const [route, query] = path.split("?");
  const name = new URLSearchParams(query ?? "").get("name") ?? undefined;
  try {
    if (method === "GET") {
      if (route === "state") return ok(await backend.state());
      if (route === "health") return ok(await backend.health());
      if (route === "history") {
        if (!name) throw new ClawkeyError("name is required");
        const versions = await backend.history(name);
        return ok({ name, versions, trace: takeTrace() });
      }
    } else {
      switch (route) {
        case "add":
          return ok(await backend.add(body));
        case "rotate":
          return ok(await backend.rotate(body));
        case "reveal":
          if (!body.name) throw new ClawkeyError("name is required");
          return ok(await backend.reveal(body.name, body.version));
        case "disable":
          return ok(await backend.disable(body.name, body.version));
        case "remove":
          if (body.confirm !== body.name) throw new ClawkeyError("type the name to confirm deletion");
          return ok(await backend.remove(body.name));
        case "reset":
          backend.reset();
          return ok({ trace: ["demo data restored  [simulated]"] });
      }
    }
    return { ok: false, status: 404, data: { error: `no route "${route}"` } };
  } catch (err) {
    return { ok: false, status: err?.status ?? 500, data: { error: err?.message ?? "unknown error" } };
  }
}
