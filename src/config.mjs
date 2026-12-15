// Where clawkey keeps its own state: one private directory, nothing in the repo.
//
//   ~/.clawkey/agent.json    { agent_id, api_key }   mode 600
//   ~/.clawkey/identity.pem  pairing identity        mode 600
//   ~/.clawkey/config.json   { vault_id, prefix, … } mode 600
//
// Credentials can also come from the environment (ONECLAW_AGENT_ID /
// ONECLAW_AGENT_API_KEY), which is what CI and the MCP wrapper use.

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const HOME = process.env.CLAWKEY_HOME || join(homedir(), ".clawkey");
export const CREDS_FILE = join(HOME, "agent.json");
export const IDENTITY_FILE = join(HOME, "identity.pem");
export const CONFIG_FILE = join(HOME, "config.json");

export const DEFAULTS = {
  base_url: process.env.ONECLAW_API_URL?.replace(/\/v1\/?$/, "") || "https://api.1claw.co",
  vault_name: "default",
  prefix: "apikeys/",
};

export function ensureHome() {
  if (!existsSync(HOME)) mkdirSync(HOME, { recursive: true, mode: 0o700 });
  chmodSync(HOME, 0o700);
  return HOME;
}

function readJson(file) {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new Error(`${file} is not valid JSON (${err.message})`);
  }
}

function writePrivateJson(file, data) {
  ensureHome();
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  chmodSync(file, 0o600);
}

export function loadConfig() {
  const stored = readJson(CONFIG_FILE) ?? {};
  const prefix = process.env.CLAWKEY_PREFIX ?? stored.prefix ?? DEFAULTS.prefix;
  return {
    ...DEFAULTS,
    ...stored,
    prefix: prefix.endsWith("/") ? prefix : prefix + "/",
    vault_id: process.env.CLAWKEY_VAULT_ID ?? stored.vault_id ?? null,
  };
}

export function saveConfig(patch) {
  const next = { ...(readJson(CONFIG_FILE) ?? {}), ...patch };
  writePrivateJson(CONFIG_FILE, next);
  return next;
}

/** Agent credentials, env first so nothing has to be written to disk in CI. */
export function loadCredentials() {
  if (process.env.ONECLAW_AGENT_API_KEY && process.env.ONECLAW_AGENT_ID) {
    return {
      agent_id: process.env.ONECLAW_AGENT_ID,
      api_key: process.env.ONECLAW_AGENT_API_KEY,
      source: "environment",
    };
  }
  const file = readJson(CREDS_FILE);
  if (!file?.api_key || !file?.agent_id) return null;
  return { agent_id: file.agent_id, api_key: file.api_key, source: CREDS_FILE };
}

export function saveCredentials(
  { agent_id, api_key, identity_pem },
  { credsFile = CREDS_FILE, identityFile = IDENTITY_FILE } = {},
) {
  writePrivateJson(credsFile, { agent_id, api_key });
  if (identity_pem) {
    ensureHome();
    writeFileSync(identityFile, identity_pem, { mode: 0o600 });
    chmodSync(identityFile, 0o600);
  }
}

export function credentialsExist() {
  return loadCredentials() !== null;
}
