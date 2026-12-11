#!/usr/bin/env node
// Build the hosted demo: the same dashboard, with the demo backend running in
// the page instead of behind a server. No vault, no agent key, no functions —
// the output is plain static files, which is the only honest way to host this.
//
//   node build-static.mjs [outdir]        default: dist

import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, process.argv[2] ?? "dist");

// Everything the demo backend needs. Each of these is browser-safe by
// construction: no node: imports, no filesystem, no SDK.
const LIB = ["errors.mjs", "rotation.mjs", "random.mjs", "paths.mjs", "shape.mjs", "demo.mjs"];

const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const repo = (pkg.repository?.url ?? "").replace(/^git\+/, "").replace(/\.git$/, "");

await rm(out, { recursive: true, force: true });
await mkdir(join(out, "lib"), { recursive: true });

for (const file of LIB) {
  const source = await readFile(join(root, "src", file), "utf8");
  if (/from "node:/.test(source)) throw new Error(`${file} imports a node: built-in — it cannot ship to the browser`);
  await writeFile(join(out, "lib", file), source);
}
await cp(join(root, "web", "lib", "local-api.js"), join(out, "lib", "local-api.js"));
await cp(join(root, "web", "styles.css"), join(out, "styles.css"));
await cp(join(root, "web", "app.js"), join(out, "app.js"));

let html = await readFile(join(root, "web", "index.html"), "utf8");
html = html.replace('<html lang="en">', '<html lang="en" data-mode="static">');
html = html.replace(
  "<title>clawkey — API keys in the 1Claw vault</title>",
  `<title>clawkey — API key manager for 1Claw</title>
<meta name="description" content="A CLI and dashboard for organising and rotating API keys stored in a 1Claw vault. This page is a self-contained demo: no vault, no network.">
<meta name="robots" content="index, follow">`,
);
// Anyone opening the hosted link lands on a dashboard with no context, so the
// page has to say what it is before it shows anything.
const intro = `
<section class="intro">
  <h1 class="intro-title">A place to keep API keys — and a nudge to replace them.</h1>
  <p class="intro-sub">
    Most API keys end up in a <code>.env</code> file on three different machines,
    and nobody remembers how old they are.
  </p>
  <ol class="intro-steps">
    <li>
      <b>Keys live in a vault</b>
      <span>One copy, in 1Claw — not scattered across files and chat history.</span>
    </li>
    <li>
      <b>Each key has an age</b>
      <span>Set a schedule. The row turns amber when it is close, red once late.</span>
    </li>
    <li>
      <b>Replacing one is a click</b>
      <span>The new value is generated in the vault and never reaches your laptop.</span>
    </li>
  </ol>
  <p class="intro-note">
    Below is the real screen with made-up data — no vault, no network calls.${repo ? ` <a href="${repo}">Source on GitHub</a>.` : ""}
  </p>
</section>
`;
html = html.replace('<div class="app">', `${intro}<div class="app">`);
await writeFile(join(out, "index.html"), html);

await writeFile(
  join(out, "styles.css"),
  (await readFile(join(out, "styles.css"), "utf8")) +
    `
/* hosted build only — the explainer above the dashboard.
   Kept deliberately short: this sits on top of the actual product, and every
   pixel it takes is a credential the visitor cannot see without scrolling. */
.intro {
  max-width: 820px;
  margin: 0 auto;
  padding: 34px 24px 24px;
  text-align: center;
}
.intro-title {
  margin: 0 0 9px;
  font-size: 25px; font-weight: 600; line-height: 1.26; letter-spacing: -.021em;
  color: var(--ink);
}
.intro-sub {
  margin: 0 auto 20px; max-width: 58ch;
  font-size: 14px; line-height: 1.55; color: var(--dim);
}
.intro-sub code {
  font-family: var(--mono); font-size: 12.5px;
  background: var(--panel-2); padding: 1px 5px; border-radius: 4px; color: var(--ink-2);
}
.intro-steps {
  list-style: none; counter-reset: step;
  margin: 0 0 16px; padding: 0;
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; text-align: left;
}
.intro-steps li { padding-top: 11px; border-top: 1px solid var(--line); counter-increment: step; }
.intro-steps b {
  display: block; margin-bottom: 3px;
  font-size: 13px; font-weight: 600; color: var(--ink);
}
.intro-steps b::before {
  content: counter(step) ". ";
  color: var(--faint); font-variant-numeric: tabular-nums;
}
.intro-steps span { font-size: 12.5px; line-height: 1.5; color: var(--dim); }
.intro-note { margin: 0; font-size: 12px; line-height: 1.5; color: var(--faint); }
.intro-note a { color: var(--info); }

.intro + .app { border-top: 1px solid var(--line); }

@media (max-width: 720px) {
  .intro { padding: 26px 16px 20px; text-align: left; }
  .intro-title { font-size: 21px; }
  .intro-sub { margin-bottom: 18px; }
  .intro-steps { grid-template-columns: 1fr; gap: 12px; }
}

@media (min-width: 1101px) {
  .intro + .app .sidebar, .intro + .app .detail { position: static; height: auto; }
}

@media (max-width: 720px) {
  .intro { padding: 36px 16px 28px; }
  .intro-title { font-size: 23px; }
  .intro-steps { grid-template-columns: 1fr; }
}
`,
);

// No scripts from anywhere else, and connect-src 'none' makes it impossible for
// this page to call out even if something tried.
await writeFile(
  join(out, "_headers"),
  `/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
`,
);

console.log(`built ${out}`);
console.log(`  ${LIB.length + 1} modules, 3 assets, no server`);
