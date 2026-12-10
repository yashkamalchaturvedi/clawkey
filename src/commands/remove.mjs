// clawkey rm — delete a credential and all its versions. Irreversible.
import { findEntry, resolveVault, unwrap } from "../client.mjs";
import { toPath, toName } from "../paths.mjs";
import { c, confirm, die, promptLine, sym } from "../ui.mjs";

export async function remove(ctx, args) {
  const name = args._[0];
  if (!name) die(`usage: ${c.cyan("clawkey rm <service/name>")}`);
  const path = toPath(name, ctx.config.prefix);
  const label = toName(path, ctx.config.prefix);
  const vault = await resolveVault(ctx);

  const entry = await findEntry(ctx, vault.id, path);
  if (!entry) die(`${label} is not in ${ctx.config.prefix}`);

  console.log(
    `\n  ${c.red(sym.warn)} ${c.bold(label)} has ${entry.versions} version${entry.versions === 1 ? "" : "s"} ` +
      `in vault "${vault.name}". Deleting removes all of them permanently.`,
  );

  if (!args.flags.yes) {
    if (!process.stdin.isTTY) die("refusing to delete without --yes when not on a terminal");
    const typed = await promptLine(`Type the name to confirm ${c.dim(`(${label})`)}`);
    if (typed !== label) die("name did not match — nothing deleted", 0);
    if (!(await confirm("Delete it?"))) die("cancelled", 0);
  }

  unwrap(await ctx.client.secrets.delete(vault.id, path), `deleting ${path}`);
  console.log(`\n  ${c.green(sym.ok)} ${label} deleted\n`);
}
