// What the web UI talks to. Two implementations behind one interface:
//
//   liveBackend  : the real 1Claw vault, the same calls the CLI makes
//   demoBackend  : in-memory fixture data, for showing the UI without a vault
//
// Every method returns plain data; values are only ever returned by reveal().

import { randomBytes } from "node:crypto";
import { listEntries, resolveVault, unwrap, ClawkeyError } from "./client.mjs";
import { toPath, toName, serviceOf } from "./paths.mjs";
import { generateValue } from "./random.mjs";
import { count, describe, setTrace, short } from "./shape.mjs";

export { takeTrace } from "./shape.mjs";
export { demoBackend } from "./demo.mjs";

// ── live ─────────────────────────────────────────────────────────────────────

export function liveBackend(ctx) {
  const { client, config } = ctx;
  let vaultPromise = null;
  const vault = () => (vaultPromise ??= resolveVault(ctx));

  // What this agent's key is actually allowed to do, so the dashboard can stop
  // offering buttons that the vault will refuse. Asked once per process. If the
  // grants cannot be read, assume full access: hiding controls on a guess would
  // be worse than letting the server say no.
  let permissionsPromise = null;
  const permissions = () =>
    (permissionsPromise ??= (async () => {
      try {
        const v = await vault();
        const grants = await client.access.listGrants(v.id);
        if (grants.error) return null;
        const mine = (grants.data.policies ?? []).filter(
          (p) => p.principal_id === ctx.creds.agent_id && (p.effect ?? "allow") === "allow",
        );
        if (mine.length === 0) return null;
        return [...new Set(mine.flatMap((p) => p.permissions ?? []))];
      } catch {
        return null;
      }
    })());

  const metadataFrom = (input, previous = {}) => {
    const metadata = { ...previous, managed_by: "clawkey" };
    if (input.every !== undefined && input.every !== null && input.every !== "") {
      const days = Number(input.every);
      if (!Number.isFinite(days) || days < 0) throw new ClawkeyError("rotation period must be a number of days");
      if (days === 0) delete metadata.rotate_every_days;
      else metadata.rotate_every_days = days;
    }
    for (const key of ["note", "owner", "url"]) {
      if (input[key] === undefined) continue;
      if (input[key] === "") delete metadata[key];
      else metadata[key] = String(input[key]);
    }
    return metadata;
  };

  const valueFrom = (input) => {
    if (input.mode === "generate") {
      return {
        value: generateValue(Number(input.length) || 40, input.charset || "alphanumeric"),
        origin: "generated locally by clawkey",
      };
    }
    if (!input.value) throw new ClawkeyError("a value is required");
    return { value: String(input.value), origin: "entered in the browser" };
  };

  return {
    mode: "live",

    async state() {
      const v = await vault();
      const entries = await listEntries(ctx, v.id);
      return {
        trace: [`secrets.list(${short(v.id)}, "${config.prefix}") → ${count(entries.length, "path")}`],
        mode: "live",
        vault: v,
        prefix: config.prefix,
        agent: { id: ctx.creds.agent_id, source: ctx.creds.source },
        permissions: await permissions(),
        base_url: config.base_url,
        entries: entries.map(describe),
      };
    },

    async health() {
      const v = await vault();
      const self = await client.agents.getSelf();
      const grants = await client.access.listGrants(v.id);
      return {
        trace: ["agents.getSelf()", `access.listGrants(${short(v.id)})`],
        agent: self.error ? { error: self.error.message } : { name: self.data.name, id: self.data.id, active: self.data.is_active },
        vault: v,
        prefix: config.prefix,
        policies: grants.error
          ? { error: grants.error.message ?? "not visible to an agent token" }
          : (grants.data.policies ?? [])
              .filter((p) => p.principal_id === ctx.creds.agent_id)
              .map((p) => ({ pattern: p.secret_path_pattern, permissions: p.permissions, effect: p.effect ?? "allow" })),
      };
    },

    async add(input) {
      const v = await vault();
      const path = toPath(input.name, config.prefix);
      const entries = await listEntries(ctx, v.id);
      if (entries.some((e) => e.path === path)) {
        throw new ClawkeyError(`${toName(path, config.prefix)} already exists, rotate it instead`, 409);
      }
      const { value, origin } = valueFrom(input);
      const metadata = metadataFrom(input, { service: serviceOf(toName(path, config.prefix)) });
      const meta = unwrap(
        await client.secrets.set(v.id, path, value, { type: input.type || "api_key", metadata }),
        `storing ${path}`,
      );
      return {
        trace: [
          `secrets.list(${short(v.id)}, "${config.prefix}")  (checking it does not exist)`,
          `secrets.set(${short(v.id)}, "${path}") → v${meta.version}`,
        ],
        name: toName(meta.path, config.prefix),
        version: meta.version,
        origin,
        length: value.length,
      };
    },

    async rotate(input) {
      const v = await vault();
      const path = toPath(input.name, config.prefix);
      const entries = await listEntries(ctx, v.id);
      const current = entries.find((e) => e.path === path);
      if (!current) throw new ClawkeyError(`${toName(path, config.prefix)} not found`, 404);

      const changesMetadata = ["every", "note", "owner", "url"].some((k) => input[k] !== undefined);
      let meta;
      let origin;
      let length = null;

      const serverSide = input.mode === "generate" && input.server !== false && !changesMetadata;
      if (serverSide) {
        meta = unwrap(
          await client.secrets.rotateGenerate(v.id, path, {
            length: Number(input.length) || 40,
            charset: input.charset || "alphanumeric",
            type: input.type || current.type,
          }),
          `rotating ${path}`,
        );
        origin = "generated inside the vault (never left it)";
      } else {
        const produced = valueFrom(input);
        origin = produced.origin;
        length = produced.value.length;
        meta = unwrap(
          await client.secrets.rotate(v.id, path, produced.value, {
            type: input.type || current.type,
            metadata: metadataFrom(input, current.metadata),
          }),
          `rotating ${path}`,
        );
      }

      if (input.disableOld) {
        unwrap(
          await client.secrets.disableVersion(v.id, path, current.version),
          `disabling v${current.version}`,
        );
      }
      return {
        trace: [
          `secrets.list(${short(v.id)}, "${config.prefix}") → live is v${current.version}`,
          serverSide
            ? `secrets.rotateGenerate(${short(v.id)}, "${path}") → v${meta.version}  (value made in the vault)`
            : `secrets.rotate(${short(v.id)}, "${path}") → v${meta.version}`,
          ...(input.disableOld ? [`secrets.disableVersion(${short(v.id)}, "${path}", ${current.version})`] : []),
        ],
        name: toName(path, config.prefix),
        from: current.version,
        to: meta.version,
        origin,
        length,
        disabledOld: Boolean(input.disableOld),
      };
    },

    async history(name) {
      const v = await vault();
      const path = toPath(name, config.prefix);
      const data = unwrap(await client.secrets.listVersions(v.id, path), `reading history of ${path}`);
      setTrace([`secrets.listVersions(${short(v.id)}, "${path}") → ${count((data.versions ?? []).length, "version")}`]);
      return [...(data.versions ?? [])]
        .sort((a, b) => b.version - a.version)
        .map((entry) => ({
          version: entry.version,
          created_at: entry.created_at,
          disabled: Boolean(entry.is_disabled),
          type: entry.type,
        }));
    },

    async reveal(name, version) {
      const v = await vault();
      const path = toPath(name, config.prefix);
      const secret = unwrap(
        version ? await client.secrets.getVersion(v.id, path, Number(version)) : await client.secrets.get(v.id, path),
        `reading ${path}`,
      );
      return {
        trace: [
          version
            ? `secrets.getVersion(${short(v.id)}, "${path}", ${version}) → plaintext, in memory only`
            : `secrets.get(${short(v.id)}, "${path}") → plaintext, in memory only`,
        ],
        value: secret.value,
        version: secret.version,
      };
    },

    async disable(name, version) {
      const v = await vault();
      const path = toPath(name, config.prefix);
      const versions = await this.history(name);
      if (versions[0]?.version === Number(version)) {
        throw new ClawkeyError(`v${version} is the live version, rotate first`, 409);
      }
      unwrap(await client.secrets.disableVersion(v.id, path, Number(version)), `disabling v${version}`);
      return {
        trace: [`secrets.disableVersion(${short(v.id)}, "${path}", ${version})`],
        name,
        version: Number(version),
      };
    },

    async remove(name) {
      const v = await vault();
      const path = toPath(name, config.prefix);
      unwrap(await client.secrets.delete(v.id, path), `deleting ${path}`);
      return { trace: [`secrets.delete(${short(v.id)}, "${path}")`], name };
    },
  };
}

/** The dashboard's one-time startup token. Server side only. */
export const newToken = () => randomBytes(24).toString("base64url");
