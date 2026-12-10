// clawkey exec — run a program with credentials in its environment and nowhere else.
//
//   clawkey exec -s openai/prod -- node app.mjs            → OPENAI_PROD
//   clawkey exec -s openai/prod:OPENAI_API_KEY -- ./deploy  → OPENAI_API_KEY
//
// The values live only in the child process's environment: no .env file is
// written, and nothing is printed.
import { spawn } from "node:child_process";
import { resolveVault, unwrap } from "../client.mjs";
import { toPath, toName, toEnvName } from "../paths.mjs";
import { c, die, sym } from "../ui.mjs";

export async function exec(ctx, args) {
  const specs = args.flags.secret ?? [];
  if (specs.length === 0 || args.passthrough.length === 0) {
    die(`usage: ${c.cyan("clawkey exec -s <service/name>[:ENV_VAR] [-s …] -- <command> [args…]")}`);
  }

  const vault = await resolveVault(ctx);
  const env = { ...process.env };
  const injected = [];

  for (const spec of specs) {
    const [rawName, explicitVar] = spec.split(":");
    const path = toPath(rawName, ctx.config.prefix);
    const label = toName(path, ctx.config.prefix);
    const varName = explicitVar || toEnvName(label);
    const secret = unwrap(await ctx.client.secrets.get(vault.id, path), `reading ${path}`);
    env[varName] = secret.value;
    injected.push(`${varName} ${c.dim(`← ${label} v${secret.version}`)}`);
  }

  const [command, ...rest] = args.passthrough;
  if (!args.flags.quiet) {
    console.error(
      `  ${c.green(sym.lock)} ${injected.join(c.dim("  ·  "))}\n  ${c.dim(sym.arrow)} ${c.dim([command, ...rest].join(" "))}\n`,
    );
  }

  const child = spawn(command, rest, { stdio: "inherit", env });
  child.on("error", (err) => die(`could not run ${command}: ${err.message}`));
  child.on("exit", (code, signal) => {
    process.exit(signal ? 1 : (code ?? 0));
  });
}
