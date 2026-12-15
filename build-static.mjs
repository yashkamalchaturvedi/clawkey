#!/usr/bin/env node
// Build the page that gets hosted. Two shapes:
//
//   node build-static.mjs [outdir]           the demo: the demo backend runs
//                                            inside the page, no vault, no
//                                            network, nothing to leak
//   node build-static.mjs --live [outdir]    the real dashboard, talking to
//                                            netlify/functions/api.mjs, which
//                                            holds the agent key and demands a
//                                            password
//
// --live is a private admin page for one person. It is marked noindex, it drops
// the explainer the demo carries, and it needs the five environment variables
// listed in the README set on the host. CLAWKEY_BUILD=live does the same thing,
// so the choice can live in Netlify rather than in this file.

import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const live = args.includes("--live") || process.env.CLAWKEY_BUILD === "live";
const out = join(root, args.find((a) => !a.startsWith("--")) ?? "dist");

// Everything the demo backend needs. Each of these is browser-safe by
// construction: no node: imports, no filesystem, no SDK.
const LIB = ["errors.mjs", "rotation.mjs", "random.mjs", "paths.mjs", "shape.mjs", "demo.mjs"];

const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const repo = (pkg.repository?.url ?? "").replace(/^git\+/, "").replace(/\.git$/, "");

await rm(out, { recursive: true, force: true });
await mkdir(join(out, "lib"), { recursive: true });

// The demo backend ships only to the demo. The live page talks to a function,
// so shipping a fake vault beside it would just be something else to confuse.
if (!live) {
  for (const file of LIB) {
    const source = await readFile(join(root, "src", file), "utf8");
    if (/from "node:/.test(source)) throw new Error(`${file} imports a node: built-in, so it cannot ship to the browser`);
    await writeFile(join(out, "lib", file), source);
  }
  await cp(join(root, "web", "lib", "local-api.js"), join(out, "lib", "local-api.js"));
}
await cp(join(root, "web", "styles.css"), join(out, "styles.css"));
await cp(join(root, "web", "app.js"), join(out, "app.js"));
for (const icon of ["logo.svg", "favicon-32.png", "apple-touch-icon.png", "icon-512.png"]) {
  await cp(join(root, "web", icon), join(out, icon));
}

let html = await readFile(join(root, "web", "index.html"), "utf8");
if (!live) html = html.replace('<html lang="en">', '<html lang="en" data-mode="static">');
html = html.replace(
  "<title>clawkey: API keys in the 1Claw vault</title>",
  live
    ? `<title>clawkey</title>
<meta name="robots" content="noindex, nofollow">`
    : `<title>clawkey: API key manager for 1Claw</title>
<meta name="description" content="A CLI and dashboard for organising and rotating API keys stored in a 1Claw vault. This page is a self-contained demo: no vault, no network.">
<meta name="robots" content="index, follow">`,
);
// Anyone opening the hosted link lands on a dashboard with no context, so the
// page has to say what it is before it shows anything.
const intro = `
<section class="intro">
  <header class="site-head">
    <span class="site-brand"><img class="site-mark" src="logo.svg" alt="" width="20" height="20">clawkey</span>
    ${repo ? `<a class="site-link" href="${repo}">Source on GitHub</a>` : ""}
  </header>
  <div class="intro-body">
    <div class="intro-lede">
      <h1 class="intro-title">A place to keep API keys, and a nudge to replace them.</h1>
      <p class="intro-sub">
        Most API keys end up in a <code>.env</code> file on three different machines,
        and nobody remembers how old they are.
      </p>
    </div>
    <ol class="intro-steps">
      <li>
        <b>Keys live in a vault</b>
        <span>One copy, in 1Claw. Not scattered across files and chat history.</span>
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
  </div>
  <p class="demo-caption">Below is the real screen, with made-up data. No vault, no network calls.</p>
</section>
`;
if (!live) html = html.replace('<div class="app">', `${intro}<div class="app">`);

// A page that just stops at the end of a table looks unfinished.
const footer = `
<footer class="site-foot">
  <span class="site-brand"><img class="site-mark" src="logo.svg" alt="" width="18" height="18">clawkey</span>
  <span class="foot-line">A personal API key manager for the 1Claw vault.</span>
  <span class="foot-links">${repo ? `<a href="${repo}">GitHub</a><a href="${repo}#readme">Docs</a><a href="${repo}/blob/main/LICENSE">MIT</a>` : ""}</span>
</footer>
`;
if (!live) html = html.replace("</body>", `${footer}</body>`);
await writeFile(join(out, "index.html"), html);

// All of this styles the explainer and the footer, which only the demo has.
if (!live) await writeFile(
  join(out, "styles.css"),
  (await readFile(join(out, "styles.css"), "utf8")) +
    `
/* Hosted build only. The header and explainer above the dashboard.
   Everything here hangs off one left edge, 18px, the same one the sidebar's
   logo sits on. The previous version was a centred 820px block, so its edges
   landed at 223px and 247px and lined up with nothing below them. */
.intro { --gutter: 18px; }

.site-head {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 13px var(--gutter);
  border-bottom: 1px solid var(--line);
}
.site-mark { width: 20px; height: 20px; display: block; border-radius: 5px; }
.site-brand {
  display: flex; align-items: center; gap: 9px;
  font-weight: 600; font-size: 14px; letter-spacing: -.01em; color: var(--ink);
}
.site-link { font-size: 12.5px; color: var(--dim); text-decoration: none; }
.site-link:hover { color: var(--ink); text-decoration: underline; }

.intro-body { padding: 30px var(--gutter) 26px; }
.intro-title {
  margin: 0 0 10px; max-width: 34ch;
  font-size: 25px; font-weight: 600; line-height: 1.26; letter-spacing: -.021em;
  color: var(--ink);
}
.intro-sub {
  margin: 0 0 24px; max-width: 62ch;
  font-size: 14px; line-height: 1.55; color: var(--dim);
}
.intro-sub code {
  font-family: var(--mono); font-size: 12.5px;
  background: var(--panel-2); padding: 1px 5px; border-radius: 4px; color: var(--ink-2);
}
/* No rules or boxes on these: directly above a real table, any horizontal rule
   reads as a column heading that failed to render. */
.intro-steps {
  list-style: none; counter-reset: step; margin: 0; padding: 0;
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px;
}
.intro-steps li { counter-increment: step; }
.intro-steps b {
  display: block; margin-bottom: 4px;
  font-size: 13px; font-weight: 600; color: var(--ink);
}
.intro-steps b::before {
  content: counter(step) ". ";
  color: var(--faint); font-variant-numeric: tabular-nums;
}
.intro-steps span { font-size: 12.5px; line-height: 1.5; color: var(--dim); }

.site-foot {
  display: flex; align-items: center; gap: 16px; flex-wrap: wrap;
  padding: 16px var(--gutter, 18px);
  border-top: 1px solid var(--line);
  font-size: 12.5px; color: var(--faint);
}
.site-foot .site-brand { font-size: 13px; color: var(--dim); }
.site-foot .site-mark { width: 18px; height: 18px; }
.foot-line { flex: 1 1 auto; min-width: 0; }
.foot-links { display: flex; gap: 16px; }
.foot-links a { color: var(--dim); text-decoration: none; }
.foot-links a:hover { color: var(--ink); text-decoration: underline; }

@media (max-width: 720px) {
  .site-foot { gap: 8px 14px; padding: 14px 16px; }
  .foot-line { flex: 0 0 100%; order: 3; }
}

.demo-caption {
  margin: 0; padding: 0 var(--gutter) 14px;
  font-size: 12px; line-height: 1.5; color: var(--faint);
}

/* The dashboard keeps a full-viewport minimum height of its own. With the
   intro stacked on top, the page was always ~300px taller than the screen and
   the table grew 271px of empty space under its last row. Let the dashboard
   take what is left of the viewport instead of a whole one. */
html { height: 100%; }
body { min-height: 100%; display: flex; flex-direction: column; }
.intro { flex: none; }
.intro + .app { min-height: 0; flex: 1 1 auto; }
.site-foot { flex: none; }

.intro + .app { border-top: 1px solid var(--line); }

/* Wide enough for two columns: the heading keeps a readable measure on the
   left and the three points fill the right, instead of the whole block
   hugging the left edge with a few hundred pixels of nothing beside it. */
@media (min-width: 1100px) {
  .intro-body {
    display: grid; grid-template-columns: minmax(0, 430px) minmax(0, 1fr);
    gap: 56px; align-items: start;
  }
  .intro-sub { margin-bottom: 0; }
  .intro-steps { grid-template-columns: 1fr; gap: 15px; }
}

@media (max-width: 720px) {
  .intro { --gutter: 16px; }
  .intro-body { padding: 24px var(--gutter) 20px; }
  .intro-title { font-size: 21px; }
  .intro-sub { margin-bottom: 20px; }
  .intro-steps { grid-template-columns: 1fr; gap: 14px; }
}

@media (min-width: 1101px) {
  .intro + .app .sidebar, .intro + .app .detail { position: static; height: auto; }
}

`,
);

// The demo gets connect-src 'none', which makes it provably unable to call
// anything. The live page has to reach its own function, so it gets 'self' and
// not a byte more: still no third-party script, style, frame or form target.
const connect = live ? "'self'" : "'none'";
await writeFile(
  join(out, "_headers"),
  `/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src ${connect}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
${live ? "  Cache-Control: no-store\n" : ""}`,
);

console.log(`built ${out}`);
console.log(live
  ? "  live mode: talks to /api/*, needs the function and its environment"
  : `  demo mode: ${LIB.length + 1} modules, no server, no vault`);
