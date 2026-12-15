// Tiny argv parser: enough for this CLI, no dependency.
//
//   clawkey add openai/prod --generate --length 40 --every 90
//   clawkey exec -s openai/prod:OPENAI_API_KEY -- node app.mjs

const ALIAS = {
  s: "secret",
  n: "name",
  y: "yes",
  h: "help",
  v: "version",
  j: "json",
};

const BOOLEAN = new Set([
  "help",
  "json",
  "yes",
  "generate",
  "reveal",
  "copy",
  "due",
  "all",
  "stdin",
  "write",
  "demo",
  "open",
  "disable-old",
  "read-only",
  "no-color",
  "quiet",
]);

const MULTI = new Set(["secret"]);

export function parseArgs(argv) {
  const out = { _: [], flags: {}, passthrough: [] };
  let i = 0;
  for (; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--") {
      out.passthrough = argv.slice(i + 1);
      break;
    }
    if (token.startsWith("--")) {
      const [rawKey, inlineValue] = splitOnce(token.slice(2), "=");
      const key = ALIAS[rawKey] ?? rawKey;
      if (BOOLEAN.has(key) && inlineValue === undefined) {
        out.flags[key] = true;
      } else {
        const value = inlineValue ?? argv[++i];
        if (value === undefined) throw new Error(`--${rawKey} needs a value`);
        assign(out.flags, key, value);
      }
      continue;
    }
    if (token.startsWith("-") && token.length > 1) {
      for (const [index, ch] of [...token.slice(1)].entries()) {
        const key = ALIAS[ch] ?? ch;
        if (BOOLEAN.has(key)) {
          out.flags[key] = true;
          continue;
        }
        // Last char of a short cluster may take a value.
        const rest = token.slice(2 + index);
        const value = rest || argv[++i];
        if (value === undefined) throw new Error(`-${ch} needs a value`);
        assign(out.flags, key, value);
        break;
      }
      continue;
    }
    out._.push(token);
  }
  return out;
}

function splitOnce(s, sep) {
  const at = s.indexOf(sep);
  return at === -1 ? [s, undefined] : [s.slice(0, at), s.slice(at + 1)];
}

function assign(flags, key, value) {
  if (MULTI.has(key)) {
    flags[key] = [...(flags[key] ?? []), value];
    return;
  }
  flags[key] = value;
}

export function num(value, fallback) {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`"${value}" is not a number`);
  return n;
}
