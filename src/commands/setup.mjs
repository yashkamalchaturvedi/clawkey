// clawkey pair / init / doctor: getting this machine talking to 1Claw.
import { generateKeyPairSync } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { AgentsResource } from "@1claw/sdk";
import { join } from "node:path";
import {
  CONFIG_FILE,
  CREDS_FILE,
  HOME,
  IDENTITY_FILE,
  loadConfig,
  loadCredentials,
  saveConfig,
  saveCredentials,
} from "../config.mjs";
import { getContext, listEntries, resolveVault, rotationStatus, unwrap } from "../client.mjs";
import { c, confirm, die, heading, hint, promptLine, relTime, sym, table } from "../ui.mjs";

const PERMISSIONS = ["read", "write", "delete"];
const READ_ONLY_PERMISSIONS = ["read"];

/**
 * clawkey pair: the pairing ceremony.
 *
 * A fresh Ed25519 identity is generated here, the human approves its
 * fingerprint in the browser, and this process collects the API key itself by
 * polling. The key is never emailed, never pasted, never printed: it goes
 * straight into ~/.clawkey/agent.json at mode 600.
 */
export async function pair(_ctx, args) {
  const config = loadConfig();
  // A read-only pairing is for somewhere else: a hosted deployment, a CI job, a
  // second machine that should only ever look. It must not become this
  // machine's identity, so it writes beside the real credentials rather than
  // over them, and leaves the shared config alone.
  const readOnly = Boolean(args.flags["read-only"]);
  const permissions = readOnly ? READ_ONLY_PERMISSIONS : PERMISSIONS;
  const name = args._[0] ?? args.flags.name ?? (readOnly ? "clawkey-readonly" : "clawkey");
  const vaultName = args.flags.vault ?? config.vault_name;
  const prefix = (args.flags.prefix ?? config.prefix).replace(/\/*$/, "/");
  const credsFile = readOnly ? join(HOME, "agent-readonly.json") : CREDS_FILE;
  const identityFile = readOnly ? join(HOME, "identity-readonly.pem") : IDENTITY_FILE;

  if (!readOnly && loadCredentials() && !args.flags.yes) {
    const existing = loadCredentials();
    console.log(
      `\n  ${c.yellow(sym.warn)} This machine is already paired (agent ${c.dim(existing.agent_id)}, from ${existing.source}).`,
    );
    if (!(await confirm("Pair again and replace those credentials?"))) die("cancelled", 0);
  }

  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" });
  const public_key = spki.subarray(spki.length - 32).toString("base64");

  const requested_access = { vault: vaultName, path: `${prefix}**`, permissions };

  heading(`Pairing "${name}" with 1Claw`);
  console.log(`  ${c.dim("asking for")}  ${c.bold(`${prefix}**`)} in vault ${c.bold(vaultName)} ${c.dim(`(${permissions.join(", ")})`)}`);
  if (readOnly) {
    console.log(`  ${c.dim("note")}        this one cannot write or delete, and will not replace your own credentials`);
  }

  const status = await AgentsResource.pair(
    config.base_url,
    {
      name,
      description: readOnly
        ? "clawkey, read-only viewer"
        : "clawkey, personal API key manager",
      public_key,
      requested_access,
    },
    (fingerprint, approvalUrl) => {
      console.log(`\n  ${c.dim("1.")} Open the approval page:\n\n      ${c.cyan(approvalUrl ?? "(check your 1Claw dashboard)")}`);
      console.log(`\n  ${c.dim("2.")} Check this fingerprint matches, then approve:\n\n      ${c.bold(fingerprint)}`);
      console.log(`\n  ${c.dim("Waiting…")}`);
    },
    { intervalMs: 3000, timeoutMs: 15 * 60_000 },
  ).catch((err) => die(err.message));

  if (status.status !== "approved" || !status.api_key) {
    die(`pairing ${status.status}${status.status === "approved" ? " (the key was already collected)" : ""}`);
  }

  saveCredentials(
    {
      agent_id: status.agent_id,
      api_key: status.api_key,
      identity_pem: privateKey.export({ type: "pkcs8", format: "pem" }),
    },
    { credsFile, identityFile },
  );

  const granted = status.granted_access ?? {};
  // Only a full pairing owns this machine's config. A read-only one is for
  // elsewhere, so it must not repoint the vault or folder the CLI uses.
  if (!readOnly) {
    const patch = { vault_name: granted.vault ?? vaultName, prefix };
    if (granted.vault_id) patch.vault_id = granted.vault_id;
    saveConfig(patch);
  }

  const masked = status.api_key.slice(0, 4) + "…" + "•".repeat(8);
  console.log(`\n  ${c.green(sym.ok)} Approved. Agent ${c.bold(status.agent_id)}`);
  console.log(`  ${c.dim("api key")}   ${masked} ${c.dim(`→ ${credsFile} (mode 600)`)}`);
  if (granted.path) {
    console.log(
      `  ${c.dim("granted")}   ${granted.path} in vault ${granted.vault ?? vaultName} ${c.dim(`(${(granted.permissions ?? []).join(", ")})`)}` +
        (granted.vault_created ? c.dim("  · vault created") : ""),
    );
  } else {
    console.log(`  ${c.yellow(sym.warn)} ${c.dim("no access was granted with the approval. Grant it in the dashboard, then run clawkey doctor")}`);
  }
  if (readOnly) {
    console.log(`\n  This key is for somewhere else, so it was not made this machine's identity.`);
    console.log(`  Read the two values out of it when you need them:\n`);
    console.log(`      ${c.cyan(`cat ${credsFile}`)}\n`);
  } else {
    console.log(`\n  Next: ${c.cyan("clawkey add openai/prod --every 90")}\n`);
  }
}

/** clawkey init: pick the vault and folder this machine will manage. */
export async function init(_ctx, args) {
  const ctx = getContext();
  const data = unwrap(await ctx.client.vault.list(), "listing vaults");
  const vaults = data.vaults ?? [];
  if (vaults.length === 0) die("this agent cannot open any vault yet. Grant it access in the 1Claw dashboard.");

  heading("Vaults this agent can open");
  console.log(
    table(
      vaults.map((v, i) => ({
        n: c.dim(`${i + 1}.`),
        name: c.bold(v.name),
        id: c.dim(v.id),
      })),
      [
        { key: "n", label: "" },
        { key: "name", label: "vault" },
        { key: "id", label: "id" },
      ],
    ),
  );

  let chosen;
  if (args.flags.vault) {
    chosen = vaults.find((v) => v.name === args.flags.vault || v.id === args.flags.vault);
    if (!chosen) die(`no vault named "${args.flags.vault}"`);
  } else if (vaults.length === 1 || !process.stdin.isTTY) {
    chosen = vaults.find((v) => v.name === ctx.config.vault_name) ?? vaults[0];
  } else {
    const answer = await promptLine("\n  Which vault?", "1");
    chosen = vaults[Number(answer) - 1] ?? vaults.find((v) => v.name === answer);
    if (!chosen) die(`"${answer}" is not one of those`);
  }

  let prefix = args.flags.prefix ?? ctx.config.prefix;
  if (!args.flags.prefix && process.stdin.isTTY) {
    prefix = await promptLine("  Vault folder for API keys", ctx.config.prefix);
  }
  prefix = prefix.replace(/\/*$/, "/");

  const config = saveConfig({ vault_id: chosen.id, vault_name: chosen.name, prefix });
  console.log(`\n  ${c.green(sym.ok)} Managing ${c.bold(prefix + "**")} in vault ${c.bold(chosen.name)}`);
  console.log(`  ${c.dim("config")}  ${CONFIG_FILE}`);

  const entries = await listEntries({ ...ctx, config: loadConfig() }, chosen.id);
  console.log(`  ${c.dim("found")}   ${entries.length} credential${entries.length === 1 ? "" : "s"} already in that folder\n`);
}

/** clawkey doctor: is everything wired up, and what needs rotating? */
export async function doctor(_ctx, args) {
  const ctx = getContext();
  const creds = ctx.creds;

  heading("Setup");
  const homeMode = existsSync(HOME) ? (statSync(HOME).mode & 0o777).toString(8) : "missing";
  const credMode = existsSync(CREDS_FILE) ? (statSync(CREDS_FILE).mode & 0o777).toString(8) : "missing";
  line("home", `${HOME} ${c.dim(`(mode ${homeMode})`)}`, homeMode === "700" || homeMode === "missing");
  line("credentials", `${creds.source} ${c.dim(`(mode ${credMode})`)}`, credMode === "600" || creds.source === "environment");
  line("api", ctx.config.base_url, true);

  const self = await ctx.client.agents.getSelf();
  if (self.error) {
    line("agent", c.red(self.error.message ?? "could not authenticate"), false);
    console.log(`\n  ${c.dim(`Re-pair with ${c.cyan("clawkey pair")} if the key was rotated or revoked.`)}\n`);
    process.exit(1);
  }
  line("agent", `${c.bold(self.data.name)} ${c.dim(self.data.id)}`, self.data.is_active);

  const vault = await resolveVault(ctx);
  line("vault", `${c.bold(vault.name)} ${c.dim(vault.id)}`, true);
  line("folder", c.bold(ctx.config.prefix + "**"), true);

  const grants = await ctx.client.access.listGrants(vault.id);
  if (grants.error) {
    line("policies", c.dim(`not visible to an agent token (${grants.error.message ?? "forbidden"})`), null);
  } else {
    const mine = (grants.data.policies ?? []).filter((p) => p.principal_id === creds.agent_id);
    if (mine.length === 0) {
      line("policies", c.yellow("no policy names this agent on that vault"), false);
    } else {
      for (const p of mine) {
        const covers = ctx.config.prefix.startsWith(p.secret_path_pattern.replace(/\*+$/, ""));
        line(
          "policy",
          `${p.secret_path_pattern} ${c.dim(`(${p.permissions.join(", ")}${p.effect === "deny" ? ", DENY" : ""})`)}`,
          covers && p.effect !== "deny" ? true : null,
        );
      }
    }
  }

  const entries = await listEntries(ctx, vault.id);
  line("read", `listed ${entries.length} credential${entries.length === 1 ? "" : "s"}`, true);

  if (args.flags.write) {
    const canary = `${ctx.config.prefix}clawkey-healthcheck`;
    const put = await ctx.client.secrets.set(vault.id, canary, "healthcheck", {
      type: "generic",
      metadata: { managed_by: "clawkey", note: "doctor --write canary" },
    });
    if (put.error) line("write", c.red(put.error.message ?? "denied"), false);
    else {
      await ctx.client.secrets.delete(vault.id, canary);
      line("write", `wrote and deleted ${c.dim(canary)}`, true);
    }
  } else {
    line("write", c.dim("not checked, run clawkey doctor --write"), null);
  }

  heading("Rotation");
  const buckets = { overdue: [], soon: [], ok: [], none: [] };
  for (const e of entries) buckets[rotationStatus(e).state].push(e);

  if (entries.length === 0) {
    hint("no credentials in the folder yet.");
  } else {
    for (const [state, label, paint] of [
      ["overdue", "overdue", c.red],
      ["soon", "due soon", c.yellow],
      ["ok", "on schedule", c.green],
      ["none", "no rotation policy", c.dim],
    ]) {
      if (buckets[state].length === 0) continue;
      console.log(`  ${paint(String(buckets[state].length).padStart(3))} ${paint(label)}`);
      for (const e of buckets[state]) {
        const { dueInDays } = rotationStatus(e);
        const detail =
          state === "none"
            ? c.dim(`last rotated ${relTime(e.rotated_at)}, set one with --every <days>`)
            : c.dim(
                state === "overdue"
                  ? `${Math.abs(dueInDays)}d past due (last rotated ${relTime(e.rotated_at)})`
                  : `${dueInDays}d left`,
              );
        console.log(`      ${sym.dot} ${e.name.padEnd(24)} ${detail}`);
      }
    }
  }

  const problems = buckets.overdue.length;
  console.log(
    problems
      ? `\n  ${c.red(sym.warn)} ${problems} credential${problems === 1 ? "" : "s"} overdue, run ${c.cyan("clawkey list --due")}\n`
      : `\n  ${c.green(sym.ok)} nothing overdue.\n`,
  );
  if (problems) process.exitCode = 1;
}

function line(label, value, good) {
  const badge = good === null ? c.dim(sym.dot) : good ? c.green(sym.ok) : c.red(sym.bad);
  console.log(`  ${badge} ${c.dim(label.padEnd(12))} ${value}`);
}
