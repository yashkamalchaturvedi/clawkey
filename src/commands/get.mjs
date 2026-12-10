// clawkey get — fetch one credential.
//
// On a terminal it prints a masked preview, because a revealed key would sit in
// the scrollback. Piped, it writes the raw value with no trailing newline, so
//   export OPENAI_API_KEY="$(clawkey get openai/prod)"
// works. `--reveal` prints it on a terminal too, `--copy` sends it to the
// clipboard without printing.
import { spawnSync } from "node:child_process";
import { resolveVault, unwrap } from "../client.mjs";
import { toPath, toName } from "../paths.mjs";
import { num } from "../args.mjs";
import { c, die, mask, relTime, sym } from "../ui.mjs";

function copyToClipboard(value) {
  const command =
    process.platform === "darwin"
      ? ["pbcopy", []]
      : process.platform === "win32"
        ? ["clip", []]
        : ["xclip", ["-selection", "clipboard"]];
  const res = spawnSync(command[0], command[1], { input: value });
  return res.status === 0;
}

export async function get(ctx, args) {
  const name = args._[0];
  if (!name) die(`usage: ${c.cyan("clawkey get <service/name> [--reveal] [--copy] [--version N]")}`);

  const path = toPath(name, ctx.config.prefix);
  const vault = await resolveVault(ctx);
  const version = args.flags.version !== undefined ? num(args.flags.version) : null;

  const secret = unwrap(
    version === null
      ? await ctx.client.secrets.get(vault.id, path)
      : await ctx.client.secrets.getVersion(vault.id, path, version),
    `reading ${path}`,
  );

  const piped = !process.stdout.isTTY;

  if (args.flags.copy) {
    if (!copyToClipboard(secret.value)) die("could not reach the clipboard tool");
    console.log(
      `\n  ${c.green(sym.ok)} ${c.bold(toName(path, ctx.config.prefix))} ${c.dim(`v${secret.version}`)} copied to the clipboard ${c.dim("(not printed)")}\n`,
    );
    return;
  }

  if (piped || args.flags.reveal) {
    process.stdout.write(secret.value);
    if (process.stdout.isTTY) process.stdout.write("\n");
    return;
  }

  console.log(`\n  ${c.bold(toName(path, ctx.config.prefix))} ${c.dim(`v${secret.version} · ${secret.type}`)}`);
  console.log(`  ${c.dim("value")}    ${mask(secret.value)}`);
  console.log(`  ${c.dim("stored")}   ${relTime(secret.created_at)}`);
  const meta = Object.entries(secret.metadata ?? {}).filter(([k]) => k !== "managed_by");
  const width = Math.max(8, ...meta.map(([k]) => k.length));
  for (const [key, value] of meta) {
    console.log(`  ${c.dim(key.padEnd(width))} ${value}`);
  }
  console.log(
    `\n  ${c.dim(`reveal with --reveal, copy with --copy, or pipe it: clawkey get ${toName(path, ctx.config.prefix)} | pbcopy`)}\n`,
  );
}
