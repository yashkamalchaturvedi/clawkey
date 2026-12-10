// Browser-safe: no Node built-ins, no network, no credentials. This is what the
// hosted demo runs, and what `clawkey serve --demo` serves locally.

import { ClawkeyError } from "./errors.mjs";
import { toPath, toName, serviceOf } from "./paths.mjs";
import { generateValue } from "./random.mjs";
import { count, describe, setTrace } from "./shape.mjs";

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();

/** Fixture data so the UI can be shown without a vault. Clearly labelled in the UI. */
function seed() {
  const make = (name, type, note, every, versions) => ({
    name,
    path: `apikeys/${name}`,
    service: serviceOf(name),
    type,
    metadata: { managed_by: "clawkey", service: serviceOf(name), ...(note ? { note } : {}), ...(every ? { rotate_every_days: every } : {}) },
    versions: versions.map((v) => ({ ...v, value: generateValue(40) })),
  });
  return [
    make("anthropic/claude-code", "api_key", "", 90, [{ version: 1, created_at: daysAgo(12), disabled: false }]),
    make("github/ci", "api_key", "deploy workflow", 30, [
      { version: 1, created_at: daysAgo(96), disabled: true },
      { version: 2, created_at: daysAgo(41), disabled: false },
    ]),
    make("openai/prod", "api_key", "personal account", 90, [{ version: 1, created_at: daysAgo(88), disabled: false }]),
    make("stripe/test", "api_key", "", 180, [{ version: 1, created_at: daysAgo(30), disabled: false }]),
    make("vercel/deploy", "api_key", "blog deploy hook", 0, [{ version: 1, created_at: daysAgo(4), disabled: false }]),
  ];
}

export function demoBackend() {
  let store = seed();
  const find = (name) => {
    const entry = store.find((e) => e.name === name);
    if (!entry) throw new ClawkeyError(`${name} not found`, 404);
    return entry;
  };
  const live = (entry) => entry.versions.reduce((a, b) => (b.version > a.version ? b : a));
  const shape = (entry) =>
    describe({
      name: entry.name,
      path: entry.path,
      service: entry.service,
      type: entry.type,
      version: live(entry).version,
      versions: entry.versions.length,
      metadata: entry.metadata,
      created_at: entry.versions[0].created_at,
      rotated_at: live(entry).created_at,
      disabled: live(entry).disabled,
    });

  const applyMetadata = (entry, input) => {
    if (input.every !== undefined && input.every !== "") {
      const days = Number(input.every);
      if (days === 0) delete entry.metadata.rotate_every_days;
      else entry.metadata.rotate_every_days = days;
    }
    for (const key of ["note", "owner", "url"]) {
      if (input[key] === undefined) continue;
      if (input[key] === "") delete entry.metadata[key];
      else entry.metadata[key] = String(input[key]);
    }
  };

  return {
    mode: "demo",

    async state() {
      return {
        trace: [`secrets.list(demo-vault, "apikeys/") → ${count(store.length, "path")}  [simulated]`],
        mode: "demo",
        vault: { id: "demo-vault", name: "demo" },
        prefix: "apikeys/",
        agent: { id: "demo-agent", source: "fixture data" },
        base_url: "(no network — nothing here is real)",
        entries: store.map(shape),
      };
    },

    async health() {
      return {
        trace: ["agents.getSelf()  [simulated]", "access.listGrants(demo-vault)  [simulated]"],
        agent: { name: "clawkey (demo)", id: "demo-agent", active: true },
        vault: { id: "demo-vault", name: "demo" },
        prefix: "apikeys/",
        policies: [{ pattern: "apikeys/**", permissions: ["read", "write", "delete"], effect: "allow" }],
      };
    },

    async add(input) {
      const name = toName(toPath(input.name, "apikeys/"), "apikeys/");
      if (store.some((e) => e.name === name)) throw new ClawkeyError(`${name} already exists`, 409);
      const value = input.mode === "generate" ? generateValue(Number(input.length) || 40, input.charset) : String(input.value ?? "");
      if (!value) throw new ClawkeyError("a value is required");
      const entry = {
        name,
        path: `apikeys/${name}`,
        service: serviceOf(name),
        type: input.type || "api_key",
        metadata: { managed_by: "clawkey", service: serviceOf(name) },
        versions: [{ version: 1, created_at: new Date().toISOString(), disabled: false, value }],
      };
      applyMetadata(entry, input);
      store.push(entry);
      store.sort((a, b) => a.name.localeCompare(b.name));
      return {
        trace: [`secrets.set(demo-vault, "apikeys/${name}") → v1  [simulated]`],
        name,
        version: 1,
        origin: input.mode === "generate" ? "generated locally" : "entered in the browser",
        length: value.length,
      };
    },

    async rotate(input) {
      const entry = find(input.name);
      const from = live(entry).version;
      const value = input.mode === "generate" ? generateValue(Number(input.length) || 40, input.charset) : String(input.value ?? "");
      if (!value) throw new ClawkeyError("a value is required");
      applyMetadata(entry, input);
      entry.versions.push({ version: from + 1, created_at: new Date().toISOString(), disabled: false, value });
      if (input.disableOld) entry.versions.find((v) => v.version === from).disabled = true;
      return {
        trace: [
          `secrets.${input.mode === "generate" && input.server !== false ? "rotateGenerate" : "rotate"}(demo-vault, "${entry.path}") → v${from + 1}  [simulated]`,
          ...(input.disableOld ? [`secrets.disableVersion(demo-vault, "${entry.path}", ${from})  [simulated]`] : []),
        ],
        name: entry.name,
        from,
        to: from + 1,
        origin: input.mode === "generate" && input.server !== false ? "generated inside the vault (never left it)" : "entered in the browser",
        length: value.length,
        disabledOld: Boolean(input.disableOld),
      };
    },

    async history(name) {
      setTrace([`secrets.listVersions(demo-vault, "apikeys/${name}")  [simulated]`]);
      return find(name)
        .versions.slice()
        .sort((a, b) => b.version - a.version)
        .map(({ version, created_at, disabled }) => ({ version, created_at, disabled, type: "api_key" }));
    },

    async reveal(name, version) {
      const entry = find(name);
      const target = version ? entry.versions.find((v) => v.version === Number(version)) : live(entry);
      if (!target) throw new ClawkeyError(`no v${version}`, 404);
      if (target.disabled) throw new ClawkeyError(`v${target.version} is disabled and cannot be read`, 403);
      return {
        trace: [`secrets.get(demo-vault, "${entry.path}") → plaintext  [simulated]`],
        value: target.value,
        version: target.version,
      };
    },

    async disable(name, version) {
      const entry = find(name);
      if (live(entry).version === Number(version)) throw new ClawkeyError(`v${version} is the live version — rotate first`, 409);
      const target = entry.versions.find((v) => v.version === Number(version));
      if (!target) throw new ClawkeyError(`no v${version}`, 404);
      target.disabled = true;
      return {
        trace: [`secrets.disableVersion(demo-vault, "apikeys/${name}", ${version})  [simulated]`],
        name,
        version: Number(version),
      };
    },

    async remove(name) {
      find(name);
      store = store.filter((e) => e.name !== name);
      return { trace: [`secrets.delete(demo-vault, "apikeys/${name}")  [simulated]`], name };
    },

    reset() {
      store = seed();
    },
  };
}
