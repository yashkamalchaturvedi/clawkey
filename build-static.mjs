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
  <p class="intro-eyebrow">clawkey</p>
  <h1 class="intro-title">A place to keep API keys — and a nudge to replace them.</h1>
  <p class="intro-sub">
    Most API keys end up in a <code>.env</code> file on three different machines,
    and nobody remembers how old they are. This keeps them in one vault and
    shows you which ones are overdue.
  </p>
  <ol class="intro-steps">
    <li>
      <b>Keys live in a vault</b>
      <span>One copy, in 1Claw — not scattered across files, notes and chat history.</span>
    </li>
    <li>
      <b>Each key has an age</b>
      <span>Give one a schedule, say every 90 days. Its row turns amber when it is
      close and red once it is late.</span>
    </li>
    <li>
      <b>Replacing one is a click</b>
      <span>The new value is generated inside the vault, so it never reaches your
      laptop. The old version stays readable until you switch it off.</span>
    </li>
  </ol>
  <p class="intro-note">
    Everything below is the real screen, with made-up data. This page has no vault
    and makes no network calls at all. Run it on your own machine and it points at
    your own.${repo ? ` <a href="${repo}">Source on GitHub</a>.` : ""}
  </p>
</section>
`;
html = html.replace('<div class="app">', `${intro}<div class="app">`);
await writeFile(join(out, "index.html"), html);

await writeFile(
  join(out, "styles.css"),
  (await readFile(join(out, "styles.css"), "utf8")) +
    `
/* hosted build only — the explainer above the dashboard */
.intro {
  max-width: 760px;
  margin: 0 auto;
  padding: 56px 24px 40px;
  text-align: center;
}
.intro-eyebrow {
  margin: 0 0 14px;
  font-size: 11px; font-weight: 600; letter-spacing: .14em; text-transform: uppercase;
  color: var(--faint);
}
.intro-title {
  margin: 0 0 14px;
  font-size: 30px; font-weight: 600; line-height: 1.22; letter-spacing: -.022em;
  color: var(--ink);
}
.intro-sub {
  margin: 0 auto 32px; max-width: 54ch;
  font-size: 15px; line-height: 1.6; color: var(--dim);
}
.intro-sub code {
  font-family: var(--mono); font-size: 13px;
  background: var(--panel-2); padding: 1px 5px; border-radius: 4px; color: var(--ink-2);
}
.intro-steps {
  list-style: none; counter-reset: step;
  margin: 0 0 30px; padding: 0;
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; text-align: left;
}
.intro-steps li {
  counter-increment: step;
  border: 1px solid var(--line); border-radius: 10px;
  background: var(--panel); padding: 16px 16px 18px;
}
.intro-steps li::before {
  content: counter(step);
  display: flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; margin-bottom: 11px; border-radius: 50%;
  background: var(--panel-2); color: var(--dim);
  font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums;
}
.intro-steps b { display: block; margin-bottom: 5px; font-size: 14px; font-weight: 600; }
.intro-steps span { font-size: 13px; line-height: 1.55; color: var(--dim); }
.intro-note {
  margin: 0; padding: 13px 18px;
  border: 1px solid var(--line); border-radius: 8px; background: var(--panel);
  font-size: 12.5px; line-height: 1.55; color: var(--dim); text-align: left;
}
.intro-note a { color: var(--info); }

.intro + .app { border-top: 1px solid var(--line); }
/* The intro makes the whole page scroll, so the panes must not stick to the
   viewport — but only where they are still columns. Narrower than this the
   detail pane is a fixed bottom sheet, and overriding it to static dropped the
   sheet off the end of the page, so tapping a row did nothing at all. */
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
