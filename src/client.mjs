// The 1Claw layer: build a client from the private credential file, resolve the
// vault, and turn the API's per-version secret rows into one entry per credential.

import { createClient } from "@1claw/sdk";
import { loadConfig, loadCredentials, saveConfig, CREDS_FILE } from "./config.mjs";
import { toName, serviceOf } from "./paths.mjs";
import { c, sym } from "./ui.mjs";
import { ClawkeyError } from "./errors.mjs";
import { rotationStatus } from "./rotation.mjs";

export { ClawkeyError } from "./errors.mjs";
export { rotationStatus } from "./rotation.mjs";

/** An expected failure: the CLI prints it, the server returns it as JSON. */

/** Build a client, or exit with instructions if the agent is not paired yet. */
export function getContext() {
  const config = loadConfig();
  const creds = loadCredentials();
  if (!creds) {
    throw new ClawkeyError(
      `no 1Claw agent credentials found.\n\n` +
        `      Run ${c.cyan("clawkey pair")} to pair this machine with your 1Claw account,\n` +
        `      or set ONECLAW_AGENT_ID and ONECLAW_AGENT_API_KEY.\n` +
        `      Looked in: ${CREDS_FILE}`,
      401,
    );
  }
  const client = createClient({
    baseUrl: config.base_url,
    agentId: creds.agent_id,
    apiKey: creds.api_key,
  });
  return { client, config, creds };
}

/** Fail with a readable message instead of a raw API envelope. */
export function unwrap(response, what) {
  if (response.error) {
    const err = response.error;
    const kind = err.type ?? err.code ?? "";
    let extra = "";
    const denied = /auth|forbidden|permission|policy/i.test(`${kind} ${err.message}`);
    if (denied) {
      extra =
        `\n\n      This agent's 1Claw policy may not cover that path or permission.\n` +
        `      Check it with ${c.cyan("clawkey doctor")}.`;
    }
    throw new ClawkeyError(
      `${what} failed: ${err.message ?? kind ?? "unknown error"}${extra}`,
      denied ? 403 : /not found/i.test(err.message ?? "") ? 404 : 502,
    );
  }
  return response.data;
}

/** Which vault to work in: config, else the one named `default`, else the only one. */
export async function resolveVault({ client, config }, { quiet = true } = {}) {
  if (config.vault_id) return { id: config.vault_id, name: config.vault_name ?? "?" };
  const data = unwrap(await client.vault.list(), "listing vaults");
  const vaults = data.vaults ?? [];
  if (vaults.length === 0) {
    throw new ClawkeyError(
      "this agent cannot open any vault yet. Grant it access in the 1Claw dashboard.",
      403,
    );
  }
  const chosen = vaults.find((v) => v.name === config.vault_name) ?? vaults[0];
  saveConfig({ vault_id: chosen.id, vault_name: chosen.name });
  if (!quiet) console.log(c.dim(`  using vault "${chosen.name}"`));
  return { id: chosen.id, name: chosen.name };
}

/**
 * All credentials under the prefix, one entry per path.
 *
 * The API lists every version as its own row; the newest version is the live
 * one, its `created_at` is when the credential was last rotated, and the oldest
 * row is when it was first added.
 */
export async function listEntries(ctx, vaultId) {
  const { client, config } = ctx;
  const data = unwrap(await client.secrets.list(vaultId, config.prefix), "listing credentials");
  const byPath = new Map();
  for (const row of data.secrets ?? []) {
    if (!row.path.startsWith(config.prefix)) continue;
    const entry = byPath.get(row.path);
    if (!entry) {
      byPath.set(row.path, {
        path: row.path,
        name: toName(row.path, config.prefix),
        service: serviceOf(toName(row.path, config.prefix)),
        type: row.type,
        version: row.version,
        versions: 1,
        metadata: row.metadata ?? {},
        rotated_at: row.created_at,
        created_at: row.created_at,
        expires_at: row.expires_at,
        disabled: Boolean(row.is_disabled),
      });
      continue;
    }
    entry.versions += 1;
    if (row.version > entry.version) {
      entry.version = row.version;
      entry.type = row.type;
      entry.metadata = row.metadata ?? {};
      entry.rotated_at = row.created_at;
      entry.expires_at = row.expires_at;
      entry.disabled = Boolean(row.is_disabled);
    }
    if (new Date(row.created_at) < new Date(entry.created_at)) entry.created_at = row.created_at;
  }
  return [...byPath.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function findEntry(ctx, vaultId, path) {
  const entries = await listEntries(ctx, vaultId);
  return entries.find((e) => e.path === path) ?? null;
}

/** Rotation status for a credential, from its `rotate_every_days` metadata. */

export function rotationLabel(entry) {
  const { state, every, dueInDays } = rotationStatus(entry);
  if (state === "none") return c.dim("no policy");
  if (state === "overdue") return c.red(`${sym.bad} ${Math.abs(dueInDays)}d overdue`);
  if (state === "soon") return c.yellow(`${sym.warn} due in ${dueInDays}d`);
  return c.green(`${sym.ok} ${dueInDays}d left`) + c.dim(` /${every}d`);
}
