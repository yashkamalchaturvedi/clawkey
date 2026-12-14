// Terminal output helpers: colour, tables, masking, prompts.
// Nothing in here ever prints a secret value unless the caller asks explicitly.

const useColor =
  !process.env.NO_COLOR &&
  process.env.TERM !== "dumb" &&
  (process.stdout.isTTY || process.env.CLAWKEY_FORCE_COLOR === "1");

const wrap = (open, close) => (s) => (useColor ? `\x1b[${open}m${s}\x1b[${close}m` : String(s));

export const c = {
  bold: wrap(1, 22),
  dim: wrap(2, 22),
  red: wrap(31, 39),
  green: wrap(32, 39),
  yellow: wrap(33, 39),
  blue: wrap(34, 39),
  magenta: wrap(35, 39),
  cyan: wrap(36, 39),
  grey: wrap(90, 39),
};

export const sym = {
  ok: "✓",
  warn: "!",
  bad: "✗",
  dot: "•",
  arrow: "→",
  lock: "🔒",
};

/** Width of a string as the terminal sees it, ignoring ANSI escapes. */
export function visibleWidth(s) {
  return String(s).replace(/\x1b\[[0-9;]*m/g, "").length;
}

function pad(s, width, align = "left") {
  const gap = Math.max(0, width - visibleWidth(s));
  return align === "right" ? " ".repeat(gap) + s : s + " ".repeat(gap);
}

/**
 * Render an aligned table.
 * columns: [{ key, label, align }]
 */
export function table(rows, columns) {
  if (rows.length === 0) return "";
  const widths = columns.map((col) =>
    Math.max(visibleWidth(col.label), ...rows.map((r) => visibleWidth(r[col.key] ?? ""))),
  );
  const trimEnd = (line) => line.replace(/\s+$/, "");
  const head = trimEnd(
    columns.map((col, i) => c.dim(pad(col.label.toUpperCase(), widths[i], col.align))).join("  "),
  );
  const body = rows.map((r) =>
    trimEnd(columns.map((col, i) => pad(r[col.key] ?? "", widths[i], col.align)).join("  ")),
  );
  return ["  " + head, ...body.map((l) => "  " + l)].join("\n");
}

/** Show the shape of a secret without revealing it. */
export function mask(value) {
  const n = value.length;
  if (n <= 8) return "•".repeat(Math.max(n, 4)) + c.dim(`  (${n} chars)`);
  return value.slice(0, 4) + "…" + "•".repeat(6) + c.dim(`  (${n} chars)`);
}

const UNITS = [
  [31557600, "y"],
  [2629800, "mo"],
  [604800, "w"],
  [86400, "d"],
  [3600, "h"],
  [60, "m"],
];

/** "3d ago" / "in 12d": compact age for tables. */
export function relTime(iso) {
  if (!iso) return c.dim("never");
  const secs = (Date.now() - new Date(iso).getTime()) / 1000;
  const abs = Math.abs(secs);
  if (abs < 60) return secs >= 0 ? "just now" : "in <1m";
  for (const [size, label] of UNITS) {
    if (abs >= size) {
      const n = Math.floor(abs / size);
      return secs >= 0 ? `${n}${label} ago` : `in ${n}${label}`;
    }
  }
  return iso;
}

export function daysSince(iso) {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

export function heading(text) {
  console.log("\n" + c.bold(text));
}

export function hint(text) {
  console.log(c.dim("  " + text));
}

export function die(message, code = 1) {
  console.error(`\n  ${c.red(sym.bad)} ${message}\n`);
  process.exit(code);
}

/** Read a line from the terminal (echoed). */
export async function promptLine(label, fallback = "") {
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`  ${label}${fallback ? c.dim(` [${fallback}]`) : ""}: `)).trim();
    return answer || fallback;
  } finally {
    rl.close();
  }
}

export async function confirm(label) {
  if (process.env.CLAWKEY_YES === "1") return true;
  const answer = (await promptLine(`${label} ${c.dim("(y/N)")}`)).toLowerCase();
  return answer === "y" || answer === "yes";
}

/**
 * Read a secret from the terminal without echoing it. Keystrokes show as dots,
 * the value stays in memory and is never written to the scrollback.
 */
export function promptHidden(label) {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) {
      reject(new Error("not a terminal. Pipe the value in with --stdin instead"));
      return;
    }
    stdout.write(`  ${label}: `);
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    let value = "";
    // Arrow/Home/End/Delete send escape sequences. Without this, their tail
    // ("[D", "[3~", …) lands in the secret as literal characters and the mask
    // gives no hint that it happened.
    let escape = 0;
    const cleanup = () => {
      stdin.setRawMode(wasRaw ?? false);
      stdin.pause();
      stdin.removeListener("data", onData);
    };

    const onData = (chunk) => {
      for (const ch of chunk) {
        if (escape === 1) {
          escape = ch === "[" || ch === "O" ? 2 : 0;
          continue;
        }
        if (escape === 2) {
          // CSI: parameter and intermediate bytes, then a final byte @ to ~
          if (ch >= "@" && ch <= "~") escape = 0;
          continue;
        }
        if (ch === "\u001b") {
          escape = 1;
          continue;
        }
        if (ch === "\r" || ch === "\n") {
          stdout.write("\n");
          cleanup();
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          // Ctrl-C
          stdout.write("\n");
          cleanup();
          reject(new Error("cancelled"));
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          if (value.length > 0) {
            value = value.slice(0, -1);
            stdout.write("\b \b");
          }
          continue;
        }
        if (ch < " ") continue;
        value += ch;
        stdout.write("•");
      }
    };
    stdin.on("data", onData);
  });
}

/** Read the whole of stdin (for `--stdin`). */
export async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
}
