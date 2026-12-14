// clawkey rotate: write a new version of a credential.
//
// Three ways to get the new value:
//   --generate         the vault generates it server-side; it never transits
//   --stdin            piped in from the provider's own CLI
//   (default)          typed at a no-echo prompt
//
// Old versions stay readable for rollback until you disable them, which is what
// makes a rotation safe to do before the old key is retired at the provider.
import { findEntry, resolveVault, unwrap } from "../client.mjs";
import { toPath, toName } from "../paths.mjs";
import { num } from "../args.mjs";
import { generateValue } from "./add.mjs";
import { c, confirm, die, mask, promptHidden, readStdin, relTime, sym } from "../ui.mjs";

const METADATA_FLAGS = ["every", "note", "owner", "url"];

export async function rotate(ctx, args) {
  const name = args._[0];
  if (!name) die(`usage: ${c.cyan("clawkey rotate <service/name> [--generate] [--disable-old]")}`);

  const path = toPath(name, ctx.config.prefix);
  const label = toName(path, ctx.config.prefix);
  const vault = await resolveVault(ctx);

  const current = await findEntry(ctx, vault.id, path);
  if (!current) {
    die(`${label} is not in ${ctx.config.prefix}. Add it with ${c.cyan(`clawkey add ${label}`)}`);
  }

  // Carry the old metadata forward, then apply any metadata flags.
  const metadata = { ...current.metadata, managed_by: "clawkey" };
  const wantsMetadataChange = METADATA_FLAGS.some((f) => args.flags[f] !== undefined);
  if (args.flags.every !== undefined) metadata.rotate_every_days = num(args.flags.every);
  if (args.flags.note !== undefined) metadata.note = String(args.flags.note);
  if (args.flags.owner !== undefined) metadata.owner = String(args.flags.owner);
  if (args.flags.url !== undefined) metadata.url = String(args.flags.url);

  console.log(
    `\n  Rotating ${c.bold(label)} ${c.dim(`(live version is v${current.version}, last rotated ${relTime(current.rotated_at)})`)}`,
  );

  let meta;
  let origin;
  let preview = null;

  if (args.flags.generate && !wantsMetadataChange) {
    // Server-side: the plaintext is created inside the vault and never sent to us.
    meta = unwrap(
      await ctx.client.secrets.rotateGenerate(vault.id, path, {
        length: num(args.flags.length, 40),
        charset: args.flags.charset ?? "alphanumeric",
        type: args.flags.type ?? current.type,
      }),
      `rotating ${path}`,
    );
    origin = "generated inside the vault (never left it)";
  } else {
    let value;
    if (args.flags.generate) {
      value = generateValue(num(args.flags.length, 40), args.flags.charset ?? "alphanumeric");
      origin = "generated locally";
    } else if (args.flags.stdin || !process.stdin.isTTY) {
      value = await readStdin();
      origin = "read from stdin";
    } else {
      value = await promptHidden(`New value for ${label}`);
      origin = "typed (not echoed)";
    }
    if (!value) die("no new value supplied");
    preview = value;
    meta = unwrap(
      await ctx.client.secrets.rotate(vault.id, path, value, {
        type: args.flags.type ?? current.type,
        metadata,
      }),
      `rotating ${path}`,
    );
  }

  console.log(
    `\n  ${c.green(sym.ok)} ${c.bold(label)}  ${c.dim(`v${current.version}`)} ${c.dim(sym.arrow)} ${c.green(`v${meta.version}`)}`,
  );
  console.log(`  ${c.dim("new value")}  ${preview ? mask(preview) : c.dim("••••••••  (never seen by this process)")}`);
  console.log(`  ${c.dim("origin")}     ${origin}`);
  if (metadata.rotate_every_days) {
    const days = metadata.rotate_every_days;
    console.log(`  ${c.dim("rotate")}     every ${days} day${days === 1 ? "" : "s"}`);
  }
  console.log(
    `  ${c.dim("rollback")}   ${c.dim(`v${current.version} still readable with clawkey get ${label} --version ${current.version}`)}`,
  );

  const shouldDisable =
    args.flags["disable-old"] ||
    (process.stdin.isTTY && (await confirm(`Disable v${current.version} now?`)));
  if (shouldDisable) {
    unwrap(
      await ctx.client.secrets.disableVersion(vault.id, path, current.version),
      `disabling v${current.version}`,
    );
    console.log(`  ${c.green(sym.ok)} v${current.version} disabled ${c.dim("(kept for audit, no longer readable)")}`);
  } else {
    console.log(
      `  ${c.dim(`retire it later with: clawkey history ${label}  ·  clawkey disable ${label} --version ${current.version}`)}`,
    );
  }
  console.log();
}
