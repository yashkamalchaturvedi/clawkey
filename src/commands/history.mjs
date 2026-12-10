// clawkey history / clawkey disable — the version trail behind one credential.
// Every rotation leaves a version; disabling one keeps it in the audit record
// but makes it unreadable.
import { resolveVault, unwrap } from "../client.mjs";
import { toPath, toName } from "../paths.mjs";
import { num } from "../args.mjs";
import { c, confirm, die, heading, relTime, sym, table } from "../ui.mjs";

export async function history(ctx, args) {
  const name = args._[0];
  if (!name) die(`usage: ${c.cyan("clawkey history <service/name>")}`);
  const path = toPath(name, ctx.config.prefix);
  const vault = await resolveVault(ctx);

  const data = unwrap(await ctx.client.secrets.listVersions(vault.id, path), `reading history of ${path}`);
  const versions = [...(data.versions ?? [])].sort((a, b) => b.version - a.version);
  if (versions.length === 0) die(`${toName(path, ctx.config.prefix)} has no versions`);

  if (args.flags.json) {
    console.log(JSON.stringify(versions, null, 2));
    return;
  }

  const live = versions[0].version;
  const rows = versions.map((v) => ({
    version: (v.version === live ? c.green("v" + v.version) : c.dim("v" + v.version)),
    state: v.is_disabled
      ? c.red(`${sym.bad} disabled`)
      : v.version === live
        ? c.green(`${sym.ok} live`)
        : c.yellow("retained"),
    created: relTime(v.created_at),
    when: c.dim(new Date(v.created_at).toISOString().replace("T", " ").slice(0, 19) + "Z"),
  }));

  heading(`${toName(path, ctx.config.prefix)} — ${versions.length} version${versions.length === 1 ? "" : "s"}`);
  console.log(
    table(rows, [
      { key: "version", label: "ver" },
      { key: "state", label: "state" },
      { key: "created", label: "age" },
      { key: "when", label: "written" },
    ]),
  );
  console.log();
}

export async function disable(ctx, args) {
  const name = args._[0];
  const version = args.flags.version !== undefined ? num(args.flags.version) : null;
  if (!name || version === null) {
    die(`usage: ${c.cyan("clawkey disable <service/name> --version <N>")}`);
  }
  const path = toPath(name, ctx.config.prefix);
  const label = toName(path, ctx.config.prefix);
  const vault = await resolveVault(ctx);

  const data = unwrap(await ctx.client.secrets.listVersions(vault.id, path), `reading history of ${path}`);
  const versions = [...(data.versions ?? [])].sort((a, b) => b.version - a.version);
  if (versions.length === 0) die(`${label} has no versions`);
  if (versions[0].version === version) {
    die(`v${version} is the live version of ${label} — rotate first, then disable the old one`);
  }
  if (!versions.some((v) => v.version === version)) die(`${label} has no v${version}`);

  if (!args.flags.yes && process.stdin.isTTY) {
    const ok = await confirm(`Disable ${label} v${version}? It can no longer be read.`);
    if (!ok) die("cancelled", 0);
  }
  unwrap(await ctx.client.secrets.disableVersion(vault.id, path, version), `disabling v${version}`);
  console.log(`\n  ${c.green(sym.ok)} ${label} v${version} disabled ${c.dim("(kept in the audit trail)")}\n`);
}
