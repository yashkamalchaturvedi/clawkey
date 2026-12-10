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
// Say plainly, in the page, that this is not anyone's real vault.
const banner = `
<p class="hosted-note">
  This is a <strong>demo</strong> — fixture data in your browser, no vault and no
  network. The real dashboard runs on your own machine against your own 1Claw
  vault.${repo ? ` <a href="${repo}">Source on GitHub</a>.` : ""}
</p>
`;
html = html.replace("<div class=\"app\">", `${banner}<div class="app">`);
await writeFile(join(out, "index.html"), html);

await writeFile(
  join(out, "styles.css"),
  (await readFile(join(out, "styles.css"), "utf8")) +
    `
/* hosted build only */
.hosted-note {
  margin: 0; padding: 9px 16px; font-size: 12.5px; text-align: center;
  color: var(--dim); background: var(--panel); border-bottom: 1px solid var(--line);
}
.hosted-note strong { color: var(--ink); font-weight: 600; }
.hosted-note a { color: var(--info); }
.hosted-note + .app .sidebar, .hosted-note + .app .detail { height: calc(100vh - 36px); }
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
