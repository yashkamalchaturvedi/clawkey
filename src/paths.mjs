// Every credential clawkey touches lives under one vault folder (the prefix,
// `apikeys/` by default). The CLI refuses to read or write outside it, which
// matches the 1Claw policy the agent is granted (`apikeys/**`).

const SAFE = /^[A-Za-z0-9][A-Za-z0-9_/-]*$/;

/** `openai/prod` → `apikeys/openai/prod` (idempotent if already prefixed). */
export function toPath(name, prefix) {
  const raw = String(name ?? "").trim().replace(/^\/+|\/+$/g, "");
  if (!raw) throw new Error("name is required, e.g. openai/prod");
  if (raw.includes("..")) throw new Error(`"${raw}" may not contain ".."`);
  if (!SAFE.test(raw)) {
    throw new Error(
      `"${raw}" may only contain letters, digits, dash, underscore and / ` +
        `(the vault rejects anything else)`,
    );
  }
  if (raw === prefix.replace(/\/$/, "") || raw.startsWith(prefix)) return raw;
  return prefix + raw;
}

/** `apikeys/openai/prod` → `openai/prod`, for display. */
export function toName(path, prefix) {
  return path.startsWith(prefix) ? path.slice(prefix.length) : path;
}

/** `openai/prod` gives `openai`, the service, used for grouping. */
export function serviceOf(name) {
  const [service] = name.split("/");
  return name.includes("/") ? service : "(ungrouped)";
}

/** An env var name a secret can be injected as: `openai/prod` → `OPENAI_PROD`. */
export function toEnvName(name) {
  return name
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase();
}

export function inPrefix(path, prefix) {
  return path.startsWith(prefix);
}
