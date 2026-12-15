// The hosted dashboard's API, against the real vault.
//
// This is the dangerous half of the project, so the rules it keeps are worth
// stating plainly:
//
//   * The agent key lives in this function's environment and nowhere else. It
//     is never sent to the browser, never written to a file, and never put in
//     an error message.
//   * Every route except `login` needs a valid session cookie. The cookie is
//     an expiry plus an HMAC of that expiry, so it cannot be forged without
//     CLAWKEY_SESSION_SECRET, and it carries no secret of its own.
//   * A secret's value is returned by `reveal` only, exactly as in the local
//     server. `state` never carries one.
//
// Anyone who has the URL and the password can read and rotate your real
// credentials. That is what this deployment is for; deploy it knowing that.

import { createClient } from "@1claw/sdk";
import { createHmac, timingSafeEqual } from "node:crypto";
import { liveBackend, takeTrace } from "../../src/backend.mjs";
import { ClawkeyError } from "../../src/errors.mjs";

const COOKIE = "clawkey_session";
const SESSION_HOURS = 12;

const env = (name) => {
  const value = process.env[name];
  return value && value.length > 0 ? value : null;
};

// Missing configuration is a deployment mistake, not a user error. Say which
// variable is missing, never what any of them contain.
function requireEnv() {
  const missing = ["CLAWKEY_WEB_PASSWORD", "CLAWKEY_SESSION_SECRET", "ONECLAW_AGENT_ID",
                   "ONECLAW_AGENT_API_KEY", "CLAWKEY_VAULT_ID"].filter((n) => !env(n));
  if (missing.length) {
    throw new ClawkeyError(`this deployment is not configured: ${missing.join(", ")} not set`, 503);
  }
}

const safeEqual = (a, b) => {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
};

const sign = (expiry) =>
  createHmac("sha256", env("CLAWKEY_SESSION_SECRET")).update(String(expiry)).digest("base64url");

const newSession = () => {
  const expiry = Date.now() + SESSION_HOURS * 3600_000;
  return `${expiry}.${sign(expiry)}`;
};

function sessionValid(raw) {
  const [expiry, signature] = String(raw ?? "").split(".");
  const at = Number(expiry);
  if (!Number.isFinite(at) || at < Date.now() || !signature) return false;
  return safeEqual(signature, sign(at));
}

const readCookie = (request, name) =>
  (request.headers.get("cookie") ?? "")
    .split(";")
    .map((part) => part.trim().split("="))
    .find(([key]) => key === name)?.[1] ?? null;

const setCookie = (value, maxAge) =>
  `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;

// Built per invocation: a warm function must not keep a vault handle around
// longer than the environment that authorised it.
function backendFromEnv() {
  const config = {
    base_url: (env("ONECLAW_API_URL") ?? "https://api.1claw.co").replace(/\/v1\/?$/, ""),
    vault_name: env("CLAWKEY_VAULT_NAME") ?? "default",
    prefix: (env("CLAWKEY_PREFIX") ?? "apikeys/").replace(/\/*$/, "/"),
    // Required, because resolving the vault by name would try to cache the id
    // to disk, and this filesystem is read only.
    vault_id: env("CLAWKEY_VAULT_ID"),
  };
  const client = createClient({
    baseUrl: config.base_url,
    agentId: env("ONECLAW_AGENT_ID"),
    apiKey: env("ONECLAW_AGENT_API_KEY"),
  });
  // state() and health() report which agent is answering, so the context needs
  // creds as well as a client. Only the id is ever shown; the key stays here.
  const creds = {
    agent_id: env("ONECLAW_AGENT_ID"),
    api_key: env("ONECLAW_AGENT_API_KEY"),
    source: "hosted function environment",
  };
  return liveBackend({ client, config, creds });
}

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });

export default async function handler(request) {
  const url = new URL(request.url);
  const route = url.pathname.replace(/^\/api\//, "");

  try {
    requireEnv();

    if (route === "login") {
      if (request.method !== "POST") return json(405, { error: "POST only" });
      const body = await request.json().catch(() => ({}));
      // One generic message, so this cannot be used to probe for a password.
      if (!safeEqual(body.password ?? "", env("CLAWKEY_WEB_PASSWORD"))) {
        return json(401, { error: "wrong password" });
      }
      return json(200, { ok: true }, { "set-cookie": setCookie(newSession(), SESSION_HOURS * 3600) });
    }

    if (route === "logout") {
      return json(200, { ok: true }, { "set-cookie": setCookie("", 0) });
    }

    if (!sessionValid(readCookie(request, COOKIE))) {
      return json(401, { error: "not signed in", login: true });
    }

    const backend = backendFromEnv();
    const name = url.searchParams.get("name") ?? undefined;

    if (request.method === "GET") {
      if (route === "state") return json(200, await backend.state());
      if (route === "health") return json(200, await backend.health());
      if (route === "history") {
        if (!name) throw new ClawkeyError("name is required");
        return json(200, { name, versions: await backend.history(name), trace: takeTrace() });
      }
    }

    if (request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      switch (route) {
        case "add":
          return json(200, await backend.add(body));
        case "rotate":
          return json(200, await backend.rotate(body));
        case "reveal":
          if (!body.name) throw new ClawkeyError("name is required");
          return json(200, await backend.reveal(body.name, body.version));
        case "disable":
          return json(200, await backend.disable(body.name, body.version));
        case "remove":
          if (body.confirm !== body.name) throw new ClawkeyError("type the name to confirm deletion");
          return json(200, await backend.remove(body.name));
        case "reset":
          throw new ClawkeyError("only demo mode can be reset", 409);
        default:
          break;
      }
    }

    return json(404, { error: `no such endpoint: ${request.method} /api/${route}` });
  } catch (err) {
    const status = err instanceof ClawkeyError ? err.status || 400 : 500;
    // Never let an upstream error object reach the client: it can carry the
    // request headers, and those carry the API key.
    const message = err instanceof ClawkeyError ? err.message : "request failed";
    if (!(err instanceof ClawkeyError)) console.error("api error:", err?.message ?? err);
    return json(status, { error: message, trace: takeTrace() });
  }
}

export const config = { path: "/api/*" };
