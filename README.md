# clawkey

A personal API key manager built on the [1Claw](https://1claw.co) vault.

Your API keys live in one folder of your 1Claw vault instead of in `.env` files,
shell profiles and screenshots. `clawkey` is the only thing that touches them: it
lists them, adds them, rotates them on a schedule you set, and hands them to a
program through its environment. No key value is written to disk by this tool,
and none is printed unless you ask for it.

## Two front ends

Everything below is available two ways: the CLI, and a local dashboard for when
you want to see the whole folder at once, or show someone what this does.

```bash
clawkey serve --demo     # fixture data, no vault, nothing to set up
clawkey serve --open     # your real vault folder
```

The demo mode is also published as a static site. See **[Hosting](#hosting)**.

![clawkey dashboard](demo/dashboard.png)

The layout is the one every key console settles on: vault and folder on the
left with a count per rotation state, one row per credential, and a detail pane
for whichever you select. A row shows the masked value with reveal and copy
beside it, the live version with a count of older ones kept, and a rotation pill
that turns amber then red as the policy runs out. The detail pane carries the
age bar, the metadata, the version history with a disable button on each
superseded version, and the `clawkey exec` line for using that credential
without copying it anywhere.

The **Activity** strip along the bottom is the point of the page: every button
prints the actual 1Claw SDK call it made, so you can watch `secrets.rotateGenerate`
and `secrets.disableVersion` go past as you click. In `--demo` mode those lines
are marked `[simulated]`, the badge in the corner reads **demo data**, and the
page never opens a socket to 1Claw. Every credential on it is fixture data
generated locally, so you can present it anywhere without exposing a real key.

The server binds to `127.0.0.1` only and mints a random token at startup, which
is why it prints a URL with `?t=…` on it. API calls without that token are
refused, so nothing else on your machine can drive the dashboard by guessing the
port. A credential's value crosses to the page only when you press **Reveal** or
**Copy**, and a revealed value hides itself again after 20 seconds.

## Hosting

Only the demo can be hosted, and that is deliberate. `clawkey serve` holds your
agent's 1Claw credentials and binds to `127.0.0.1`; that locality is the
security property, not a limitation. Putting it on a public host would mean
putting an agent key with `read, write, delete` on your vault behind a public
URL, which is the thing this tool exists to avoid.

Demo mode has no such problem. It is a fixture in memory with no network and no
credentials, so it builds to plain static files:

```bash
node build-static.mjs     # → dist/
```

The build copies the browser-safe modules (`errors`, `rotation`, `random`,
`paths`, `shape`, `demo`) and refuses to ship any file that imports a `node:`
built-in, so the hosted page cannot quietly grow a server dependency. The same
`web/app.js` runs in both places: it picks its transport from
`data-mode="static"` on the page, calling either the local clawkey server or
`web/lib/local-api.js`, which mirrors the server's routes against the demo
backend in the browser.

The hosted page also carries a short explainer above the dashboard, because
anyone opening the link arrives at a screen full of credentials with no idea
what they are looking at. The local dashboard does not, since you already know.

`netlify.toml` builds it on push. The published headers set
`connect-src 'none'`, so the page provably cannot call anything.

To connect it the first time: on Netlify, **Add new site → Import an existing
project → GitHub → clawkey**. The build command and publish directory come from
`netlify.toml`, so there is nothing to fill in, and no environment variables to
set, since the demo has no secrets to give it. Every push to `main` redeploys.

## Why a vault instead of `.env`

| `.env` on disk | clawkey + 1Claw |
|---|---|
| Plaintext in your home directory, backed up to who knows where | Encrypted in the vault, fetched into memory at run time |
| No history, the old key is simply gone | Every rotation keeps a version you can roll back to |
| "When did I last rotate this?" Nobody knows | `rotate_every_days` per credential, and `clawkey doctor` tells you what's overdue |
| Anything that can read your disk can read the key | A 1Claw policy decides which paths this machine may read or write |
| Rotating means editing files on every machine | Rotate once; every machine picks up the new version on its next read |

## Install

Node 18+ and a 1Claw account.

```bash
npm install
npm link        # puts `clawkey` on your PATH
```

Or skip the link and run `node bin/clawkey.mjs …`.

## Setup

### 1. Pair this machine

```bash
clawkey pair
```

This generates a fresh Ed25519 identity, asks 1Claw to enroll an agent named
`clawkey`, and requests exactly one grant: **read, write and delete on
`apikeys/**` in your `default` vault**. You get an approval URL and a
fingerprint:

```
  Pairing "clawkey" with 1Claw
  asking for  apikeys/** in vault default (read, write, delete)

  1. Open the approval page:

      https://1claw.co/approve/…

  2. Check this fingerprint matches, then approve:

      SHA256:kR0p…

  Waiting…
```

Open the page, confirm the fingerprint matches what your terminal shows, and
approve. The CLI then collects its own API key by polling. The key is never
emailed, never pasted, never printed. It lands in `~/.clawkey/agent.json` at mode
`600`, and 1Claw creates the `apikeys/**` policy for you.

> Already have an agent? Export `ONECLAW_AGENT_ID` and `ONECLAW_AGENT_API_KEY`
> instead and skip pairing. `clawkey` prefers the environment over the file,
> which is what CI should use.

### 2. Choose the vault and folder

```bash
clawkey init                          # interactive
clawkey init --vault default --prefix apikeys/
```

Everything `clawkey` does is scoped to that folder. `clawkey get ../weather/key`
is refused by the CLI before it reaches the network, and the 1Claw policy refuses
it again on the server.

### 3. Check it

```bash
clawkey doctor --write
```

```
Setup
  ✓ home         /Users/you/.clawkey (mode 700)
  ✓ credentials  /Users/you/.clawkey/agent.json (mode 600)
  ✓ api          https://api.1claw.co
  ✓ agent        clawkey 78b997fd-…
  ✓ vault        default f5616cb4-…
  ✓ folder       apikeys/**
  ✓ policy       apikeys/** (read, write, delete)
  ✓ read         listed 5 credentials
  ✓ write        wrote and deleted apikeys/clawkey-healthcheck

Rotation
    1 due soon
      • github/ci                1d left
    4 on schedule
      • anthropic/claude-code    90d left
      …
```

`doctor` exits non-zero when something is overdue, so it works in a login script
or a cron job.

## Organising credentials

A credential is named `service/label`, which becomes `apikeys/service/label` in
the vault:

```
apikeys/
├── anthropic/claude-code
├── github/ci
├── openai/prod
├── stripe/test
└── vercel/deploy
```

Names may contain letters, digits, `-`, `_` and `/`. The vault rejects anything
else, and so does `clawkey`, with a clearer message. Each credential carries
metadata: `service`, `rotate_every_days`, and optional `note`, `owner` and `url`.

## Commands

| Command | What it does |
|---|---|
| `clawkey serve [--demo] [--port N] [--open]` | Local dashboard, the same folder in a browser |
| `clawkey pair [name]` | Pair this machine; you approve the fingerprint in a browser |
| `clawkey init` | Pick the vault and the folder to manage |
| `clawkey doctor [--write]` | Check access and report rotation debt |
| `clawkey list [filter] [--due] [--json]` | One row per credential: version, age, rotation status. `v4 +3` means version 4 is live and three older versions are retained |
| `clawkey add <name>` | Store a new credential |
| `clawkey get <name>` | Read one, masked on a terminal, raw when piped |
| `clawkey rotate <name>` | Write a new version |
| `clawkey history <name>` | The version trail |
| `clawkey disable <name> --version N` | Retire an old version (kept for audit, no longer readable) |
| `clawkey rm <name> [--yes]` | Delete a credential and every version |
| `clawkey exec -s <name>[:VAR] -- <cmd>` | Run a command with credentials in its environment |

`ls`, `set`, `show` and `del` work as aliases.

### Adding

Three ways to supply a value, and none of them puts it in your shell history:

```bash
clawkey add openai/prod --every 90 --note "personal account"
#   Value for openai/prod: ••••••••••••••••     ← typed, not echoed

pbpaste | clawkey add stripe/test --stdin --every 180

clawkey add internal/webhook --generate --length 48 --charset base64
```

`--every <days>` sets the rotation period that `list` and `doctor` report
against. Without it the credential shows `no policy` and is never flagged.

### Reading

```bash
clawkey get openai/prod                 # masked preview + metadata
clawkey get openai/prod --reveal        # prints the value
clawkey get openai/prod --copy          # clipboard, nothing printed
clawkey get openai/prod --version 2     # an older version

export OPENAI_API_KEY="$(clawkey get openai/prod)"
```

When stdout is a pipe, `get` writes the raw value with no trailing newline, so
command substitution works. When it's a terminal, you get a masked preview
instead, since a revealed key would otherwise sit in your scrollback forever.

### Rotating

```bash
clawkey rotate github/ci --generate --disable-old
```

```
  Rotating github/ci (live version is v3, last rotated 2m ago)

  ✓ github/ci  v3 → v4
  new value  ••••••••  (never seen by this process)
  origin     generated inside the vault (never left it)
  rotate     every 30 days
  rollback   v3 still readable with clawkey get github/ci --version 3
  ✓ v3 disabled (kept for audit, no longer readable)
```

With `--generate` and no metadata flags, the vault generates the new value
server-side: it is created inside 1Claw and never travels to this machine. Add
`--every`/`--note`/`--owner`/`--url` and `clawkey` generates locally instead, so
it can write the metadata in the same version.

The old version stays readable until you disable it. That is the point: rotate
first, update the provider, confirm the new key works, *then* retire the old one.

```bash
clawkey rotate stripe/live                      # prompts for the new value
stripe api-keys create | clawkey rotate stripe/live --stdin
clawkey history stripe/live
clawkey disable stripe/live --version 4
```

### Using keys in applications

```bash
clawkey exec -s openai/prod:OPENAI_API_KEY -s stripe/test -- node app.mjs
```

```
  🔒 OPENAI_API_KEY ← openai/prod v3  ·  STRIPE_TEST ← stripe/test v1
  → node app.mjs
```

Without `:VAR` the variable name is derived from the credential name
(`openai/prod` → `OPENAI_PROD`). The values exist only in the child process's
environment. No `.env` file is written and nothing is printed. Add `--quiet` to
drop the banner.

## How 1Claw is used

1Claw is not a detail in this project. It is the whole storage layer. `clawkey`
has no database, no cache and no key file of its own. Every read goes to the
vault, every write goes to the vault, and nothing is kept between commands.

### Getting permission

`clawkey pair` runs a pairing ceremony through `AgentsResource.pair()`
([`src/commands/setup.mjs`](src/commands/setup.mjs)). It generates an Ed25519
keypair locally, sends 1Claw the **public** half along with the access it wants,
then prints a `SHA256:` fingerprint and an approval URL. You compare the
fingerprint on 1Claw's page and approve; `clawkey` polls until then and collects
its own API key over the wire.

The API key is never emailed, pasted or printed. The private key stays in
`~/.clawkey/identity.pem` at mode `600`.

### The blast radius is fixed at pairing time

```js
{ vault: "default", path: "apikeys/**", permissions: ["read", "write", "delete"] }
```

1Claw creates that policy on approval, and it is the entire boundary. This is
not theoretical: credentials elsewhere in the same vault are invisible to this
agent. `clawkey list` cannot see them and `clawkey rm` cannot touch them.

### What each command calls

| clawkey | 1Claw SDK |
|---|---|
| `list` | `vault.list()` then `secrets.list(vaultId, "apikeys/")` |
| `add` | `secrets.set(vaultId, path, value, { type, metadata })` |
| `rotate --generate` | `secrets.rotateGenerate(vaultId, path, { length, charset })` |
| `rotate` (pasted value) | `secrets.rotate(vaultId, path, value, …)` |
| `get`, `exec` | `secrets.get` / `secrets.getVersion` |
| `history` | `secrets.listVersions` |
| `disable --version N` | `secrets.disableVersion` |
| `rm` | `secrets.delete` |
| `doctor` | `agents.getSelf()`, `access.listGrants(vaultId)`, and a write canary |

### Why `rotateGenerate` is the default

`secrets.rotateGenerate` creates the new value **inside the vault**. It never
travels to your machine, never lands in a variable in this process, and never
reaches your terminal or your shell history. `clawkey` only falls back to
generating locally when you are changing metadata at the same time, because that
needs a round trip anyway.

### The rotation schedule is clawkey's idea, stored in 1Claw

1Claw has no concept of "replace this every 90 days". `clawkey` keeps it as
ordinary metadata on the secret:

```json
"metadata": {
  "rotate_every_days": 90,
  "service": "github",
  "note": "deploy workflow",
  "managed_by": "clawkey"
}
```

Everything amber and red is computed locally in
[`src/rotation.mjs`](src/rotation.mjs) from `rotated_at` against that number.
Because the policy lives in the vault rather than in a local config file, it
travels with the secret: pair a second machine and it sees the same schedule
immediately, with nothing to sync.

Versioning belongs to 1Claw too. Rotating adds a version and the previous one
stays readable until `disableVersion` retires it, and that gap is the rollback
window, and it is why `rotate` does not disable the old version unless you ask.

### One quirk worth knowing

`secrets.list()` returns **one row per version**, not one per path, so five
credentials with history arrive as twenty rows. `listEntries()` in
[`src/client.mjs`](src/client.mjs) groups them by path, taking the highest
version as live, the newest `created_at` as "last rotated" and the oldest as
"added".

### In demo mode

[`src/demo.mjs`](src/demo.mjs) mimics every one of these calls against a fixture
and tags each one `[simulated]`. Same UI, same Activity log, no vault and no
network, which is what makes the hosted page safe to publish.

## What is stored where

| Thing | Where | Mode |
|---|---|---|
| Agent id + API key | `~/.clawkey/agent.json` | `600` |
| Pairing identity | `~/.clawkey/identity.pem` | `600` |
| Vault id, vault name, folder prefix | `~/.clawkey/config.json` | `600` |
| Every credential value | the 1Claw vault, encrypted | n/a |

Nothing else. No cache, no `.env`, no history file. Override the directory with
`CLAWKEY_HOME`, the vault with `CLAWKEY_VAULT_ID`, the folder with
`CLAWKEY_PREFIX`, and the credentials with `ONECLAW_AGENT_ID` /
`ONECLAW_AGENT_API_KEY`. `CLAWKEY_YES=1` skips confirmation prompts for scripts.

Every read, write and rotation is recorded in 1Claw's audit trail, which you can
query from the dashboard with your user account. (Agent tokens deliberately
cannot read the org audit log, so `clawkey` does not try to.)

## The videos

Two cuts ship with the project, both built from footage of the real tool
against a real vault:

| File | Length | What it is |
|---|---|---|
| `demo/video/clawkey-explainer.mp4` | 60s | The full walk-through: list, add, rotate, history, exec, the 1Claw vault and agent, the dashboard, doctor |
| `demo/video/clawkey-trailer.mp4` | 20s | The short version, for a post |

Captions are burned in. [`demo/video/NARRATION.md`](demo/video/NARRATION.md)
has the same words timed to each shot, if you want to record a voice over the
top instead.

The terminal is not a re-enactment. `demo/record.py` runs the commands in
`demo/video-session.txt` inside a real pty against your own vault and saves
every byte with a timestamp; the video replays that transcript. The writes in
it go to a throwaway credential that the last line deletes, so recording does
not disturb anything you keep.

```bash
python3 demo/record.py demo/video-session.txt demo/video/session.json
node demo/video/capture.mjs            # screenshots of the live dashboard
node demo/video/make-video.mjs explainer
node demo/video/make-video.mjs trailer
```

| File | What it does |
|---|---|
| [`demo/video/shots.mjs`](demo/video/shots.mjs) | The edit: each scene's source, length and caption. `from` is a second offset into the recording |
| [`demo/video/capture.mjs`](demo/video/capture.mjs) | Starts `clawkey serve` and photographs the real dashboard, then does the same in `--demo` mode |
| [`demo/video/make-video.mjs`](demo/video/make-video.mjs) | Composes every frame in Chrome and encodes with ffmpeg |

Both scripts mask anything that identifies the account before it reaches a
frame: the home directory, and any vault or agent UUID, shortened to the same
eight characters the dashboard already shows. If you re-shoot anything, check
that the masking still catches it before you publish.

## Recording a demo

[`demo/VIDEO-SCRIPT.md`](demo/VIDEO-SCRIPT.md) is a shot-by-shot script for a
two-minute screen recording: seven scenes, the exact commands to type, what to
say over each one, and a 90-second cut. It ends with a table of what to do if a
command misbehaves mid-take.

```bash
sh demo/seed.sh seed     # five demo credentials, all generated, no real keys
sh demo/seed.sh clean    # remove them again
```

There is also a scripted GIF pipeline, if you ever want one unattended:

| File | What it does |
|---|---|
| [`demo/record.py`](demo/record.py) | Runs bash inside a pty, types `demo/session.txt` character by character, waits for the shell prompt between commands, and saves every byte with a timestamp to `demo/session.json` |
| [`demo/terminal.mjs`](demo/terminal.mjs) | A small terminal emulator (SGR colour, `\r`, `\b`, erase, clear) that replays the transcript into screen snapshots |
| [`demo/make-gif.mjs`](demo/make-gif.mjs) | Renders one frame per 1/10 s with the installed Chrome, caps long idle gaps, and assembles the GIF with ffmpeg |

```bash
make demo     # record demo/session.txt against your vault, then build the GIF
```

Needs Python 3, ffmpeg, and Google Chrome (set `CHROME_PATH` if it is somewhere
unusual). `DEMO_FPS` and `DEMO_MAX_GAP` tune the result.

## Project layout

```
bin/clawkey.mjs          entry point: arg parsing and dispatch
src/args.mjs             tiny argv parser
src/config.mjs           ~/.clawkey: credentials, config, file modes
src/paths.mjs            name ⇄ vault path, and the folder containment rule
src/client.mjs           1Claw client, vault resolution, rotation status
src/ui.mjs               colour, tables, masking, no-echo prompt
src/commands/            one file per group of commands
src/commands/serve.mjs   the local dashboard's HTTP server and JSON API
src/backend.mjs          what the dashboard calls: live vault, or demo fixtures
web/                     the dashboard page (no framework, no build step)
web/logo.svg             the mark, and the 32/180/512px icons beside it
build-static.mjs         builds dist/: the hosted demo, with no live vault in it
demo/VIDEO-SCRIPT.md     shot-by-shot script for a 2 minute screen recording
demo/seed.sh             put the vault folder into a good state for a take
demo/record.py           record a real shell session into a timed transcript
demo/video/              the two films, their edit, and how they were made
demo/serve-dist.mjs      serve dist/ locally with the production headers applied
```

## Troubleshooting

**`no 1Claw agent credentials found`** Run `clawkey pair`, or export
`ONECLAW_AGENT_ID` and `ONECLAW_AGENT_API_KEY`.

**`… failed: … policy …`** The agent's grant does not cover that path or
permission. `clawkey doctor` prints the policies that name this agent; widen the
grant in the 1Claw dashboard, or re-pair with `clawkey pair --prefix <folder>`.

**`this agent cannot open any vault yet`** The pairing was approved without a
grant. Add a policy for the agent in the dashboard, then `clawkey init`.

**A rotation went wrong.** The previous version is still there:
`clawkey history <name>`, then `clawkey get <name> --version <N>`. Disabled
versions cannot be read; that is deliberate.

**The dashboard says "bad or missing token"** Open the full URL that
`clawkey serve` printed, including `?t=…`. The page drops the token from the
address bar once it has loaded, so reloading by hand loses it; use the terminal's
link again, or restart the server for a fresh one.

## Licence

MIT.
