// clawkey add — store a new credential under the vault folder.
// The value comes from a no-echo prompt, from stdin, or is generated locally;
// it is never written to a file, an env var, or the scrollback.
import { findEntry, resolveVault, unwrap } from "../client.mjs";
import { toPath, serviceOf, toName } from "../paths.mjs";
import { num } from "../args.mjs";
import { generateValue } from "../random.mjs";

export { generateValue } from "../random.mjs";
import { c, die, mask, promptHidden, readStdin, sym } from "../ui.mjs";



export async function collectValue(args, label) {
  if (args.flags.generate) {
    return {
      value: generateValue(num(args.flags.length, 40), args.flags.charset ?? "alphanumeric"),
      origin: "generated locally",
    };
  }
  if (args.flags.stdin || !process.stdin.isTTY) {
    const value = await readStdin();
    if (!value) die("nothing arrived on stdin");
    return { value, origin: "read from stdin" };
  }
  const value = await promptHidden(label);
  if (!value) die("no value entered");
  return { value, origin: "typed (not echoed)" };
}

export async function add(ctx, args) {
  const name = args._[0];
  if (!name) die(`usage: ${c.cyan("clawkey add <service/name> [--generate] [--every <days>]")}`);

  const path = toPath(name, ctx.config.prefix);
  const vault = await resolveVault(ctx);

  const existing = await findEntry(ctx, vault.id, path);
  if (existing) {
    die(
      `${toName(path, ctx.config.prefix)} already exists at v${existing.version}.\n` +
        `      To replace the value and keep the history, use ` +
        `${c.cyan(`clawkey rotate ${toName(path, ctx.config.prefix)}`)}.`,
    );
  }

  const { value, origin } = await collectValue(args, `Value for ${toName(path, ctx.config.prefix)}`);

  const metadata = {
    managed_by: "clawkey",
    service: serviceOf(toName(path, ctx.config.prefix)),
  };
  if (args.flags.every !== undefined) metadata.rotate_every_days = num(args.flags.every);
  if (args.flags.note) metadata.note = String(args.flags.note);
  if (args.flags.url) metadata.url = String(args.flags.url);
  if (args.flags.owner) metadata.owner = String(args.flags.owner);

  const meta = unwrap(
    await ctx.client.secrets.set(vault.id, path, value, {
      type: args.flags.type ?? "api_key",
      metadata,
    }),
    `storing ${path}`,
  );

  console.log(`\n  ${c.green(sym.ok)} Added ${c.bold(toName(meta.path, ctx.config.prefix))} ${c.dim(`(v${meta.version}, ${meta.type})`)}`);
  console.log(`  ${c.dim("vault path")}  ${meta.path}`);
  console.log(`  ${c.dim("value")}       ${mask(value)} ${c.dim(`· ${origin}`)}`);
  if (metadata.rotate_every_days) {
    const days = metadata.rotate_every_days;
    console.log(`  ${c.dim("rotate")}      every ${days} day${days === 1 ? "" : "s"}`);
  }
  console.log();
}
