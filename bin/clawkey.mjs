#!/usr/bin/env node
// clawkey — a personal API key manager backed by the 1Claw vault.
//
// Credentials live in one vault folder, this CLI is the only thing that touches
// them, and no secret value is ever written to disk or printed unless you ask.

import { readFileSync } from "node:fs";
import { parseArgs } from "../src/args.mjs";
import { getContext } from "../src/client.mjs";
import { c, die, sym } from "../src/ui.mjs";
import { loadConfig } from "../src/config.mjs";

import { list } from "../src/commands/list.mjs";
import { add } from "../src/commands/add.mjs";
import { get } from "../src/commands/get.mjs";
import { rotate } from "../src/commands/rotate.mjs";
import { history, disable } from "../src/commands/history.mjs";
import { remove } from "../src/commands/remove.mjs";
import { exec } from "../src/commands/exec.mjs";
import { pair, init, doctor } from "../src/commands/setup.mjs";
import { serve } from "../src/commands/serve.mjs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

// needsClient: false for the commands that run before credentials exist.
const COMMANDS = {
  pair: { run: pair, needsClient: false, summary: "pair this machine with your 1Claw account" },
  init: { run: init, needsClient: false, summary: "choose the vault and folder to manage" },
  doctor: { run: doctor, needsClient: false, summary: "check access and report what needs rotating" },
  // serve builds its own context so it can fail in the terminal, not the browser.
  serve: { run: serve, needsClient: false, summary: "open the local dashboard in a browser" },
  list: { run: list, needsClient: true, summary: "list credentials (paths and metadata only)" },
  add: { run: add, needsClient: true, summary: "store a new credential" },
  get: { run: get, needsClient: true, summary: "read one credential" },
  rotate: { run: rotate, needsClient: true, summary: "write a new version of a credential" },
  history: { run: history, needsClient: true, summary: "show a credential's version trail" },
  disable: { run: disable, needsClient: true, summary: "retire an old version" },
  rm: { run: remove, needsClient: true, summary: "delete a credential and all its versions" },
  exec: { run: exec, needsClient: true, summary: "run a command with credentials in its environment" },
};

const ALIASES = { ls: "list", set: "add", new: "add", show: "get", del: "rm", remove: "rm", help: null };

function usage() {
  const prefix = (() => {
    try {
      return loadConfig().prefix;
    } catch {
      return "apikeys/";
    }
  })();

  console.log(`
  ${c.bold("clawkey")} ${c.dim("v" + version)} — personal API key manager on the 1Claw vault

  ${c.dim("Credentials live in")} ${c.bold(prefix + "**")} ${c.dim("inside your vault.")}

  ${c.bold("DASHBOARD")}
    clawkey serve [--port 7420] [--open] ${c.dim("the same folder, in a browser")}
    clawkey serve --demo                 ${c.dim("fixture data, no vault — for showing people")}

  ${c.bold("SETUP")}
    clawkey pair [name]                  ${c.dim("pair this machine (you approve the fingerprint)")}
    clawkey init [--vault V] [--prefix P] ${c.dim("choose the vault and folder")}
    clawkey doctor [--write]             ${c.dim("check access, report rotation debt")}

  ${c.bold("EVERY DAY")}
    clawkey list [filter] [--due] [--json]
    clawkey add <service/name> [--generate] [--every <days>] [--note "…"]
    clawkey get <service/name> [--reveal | --copy] [--version N]
    clawkey rotate <service/name> [--generate] [--disable-old]
    clawkey history <service/name>
    clawkey disable <service/name> --version N
    clawkey rm <service/name> [--yes]
    clawkey exec -s <service/name>[:ENV_VAR] -- <command>

  ${c.bold("WHERE VALUES COME FROM")}
    ${c.dim("--generate")}   the vault generates it; on rotate it never leaves the vault
    ${c.dim("--stdin")}      piped in, e.g. ${c.dim("| clawkey add stripe/live --stdin")}
    ${c.dim("(default)")}    typed at a prompt that does not echo

  ${c.bold("EXAMPLES")}
    ${c.cyan("clawkey add openai/prod --every 90 --note 'personal account'")}
    ${c.cyan("clawkey rotate github/ci --generate --disable-old")}
    ${c.cyan("clawkey exec -s openai/prod:OPENAI_API_KEY -- node app.mjs")}
    ${c.cyan('export OPENAI_API_KEY="$(clawkey get openai/prod)"')}

  ${c.dim(`${sym.lock} No value is written to disk or printed unless you ask with --reveal.`)}
`);
}

async function main() {
  const argv = process.argv.slice(2);
  let name = argv[0];
  const rest = argv.slice(1);

  if (!name || name === "help" || name === "--help" || name === "-h") {
    usage();
    return;
  }
  if (name === "--version" || name === "-v") {
    console.log(version);
    return;
  }
  if (name in ALIASES && ALIASES[name]) name = ALIASES[name];

  const command = COMMANDS[name];
  if (!command) {
    const guess = Object.keys(COMMANDS).find((k) => k.startsWith(name[0]));
    die(`unknown command "${name}"${guess ? ` — did you mean ${c.cyan("clawkey " + guess)}?` : ""}\n      ${c.dim("clawkey help lists them all")}`);
  }

  let args;
  try {
    args = parseArgs(rest);
  } catch (err) {
    die(err.message);
  }
  if (args.flags.help) {
    usage();
    return;
  }

  const ctx = command.needsClient ? getContext() : null;
  await command.run(ctx, args);
}

main().catch((err) => {
  if (err?.message === "cancelled") {
    console.error(`\n  ${c.dim("cancelled")}\n`);
    process.exit(130);
  }
  die(err?.message ?? String(err));
});
