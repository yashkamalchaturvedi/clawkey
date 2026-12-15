# clawkey

A personal API key manager built on the [1Claw](https://1claw.co) vault.

Your API keys live in one folder of your 1Claw vault instead of in `.env` files,
shell profiles and screenshots. `clawkey` is the only thing that touches them: it
lists them, adds them, rotates them on a schedule you set, and hands them to a
program through its environment. No key value is written to disk by this tool,
and none is printed unless you ask for it.

## Two front ends

```bash
clawkey serve --demo     # fixture data, no vault, nothing to set up
clawkey serve --open     # your real vault folder
```

![clawkey dashboard](demo/dashboard.png)

Vault and folder on the left with a count per rotation state, one row per
credential, a detail pane for the selected one. The rotation pill turns amber
then red as the policy runs out. The **Activity** strip prints the actual 1Claw
SDK call behind every button, so you can watch `secrets.rotateGenerate` go past
as you click; in `--demo` mode those lines read `[simulated]` and the page never
opens a socket.

The server binds to `127.0.0.1` and mints a random token at startup, which is
why it prints a URL with `?t=…`. A value crosses to the page only on **Reveal**
or **Copy**, and hides itself again after 20 seconds.

## Hosting

One repo, two deployments, chosen by `CLAWKEY_BUILD` on the host.

### The demo (default)

Static files with the demo backend running inside the page. No vault, no
credentials, no function, and `connect-src 'none'`, so the page provably cannot
call anything.

```bash
node build-static.mjs                  # -> dist/
node demo/serve-dist.mjs               # preview with the real headers
```

On Netlify: **Add new site -> Import an existing project -> GitHub -> clawkey**.
Nothing to fill in.

### The live dashboard

`CLAWKEY_BUILD=live` builds the real thing instead: the page talks to
[`netlify/functions/api.mjs`](netlify/functions/api.mjs), which holds the agent
key and serves the same routes as `clawkey serve`.

**Read this before deploying it.** Anyone with the URL and the password can read
and rotate your real API keys. The agent key sits in the function's environment,
so a mistake there is a mistake about your whole `apikeys/**` folder. The page is
marked `noindex`, but that is politeness, not a control. If you would not give
someone your keys, do not give them this URL and password.

What the function does do:

- The agent key stays in the environment. It is never sent to the browser,
  never written to a file, and never put in an error message.
- Every route but `login` needs a session cookie, which is an expiry plus an
  HMAC of it. `HttpOnly`, `Secure`, `SameSite=Strict`, twelve hours.
- The password is compared in constant time, and a wrong one gets a generic
  failure and no cookie.
- A value is returned by `reveal` only. `state` never carries one.

Five variables, all set on the host, none in this repo:

| Variable | What it is |
|---|---|
| `CLAWKEY_BUILD` | `live` |
| `CLAWKEY_WEB_PASSWORD` | the password the page asks for |
| `CLAWKEY_SESSION_SECRET` | any long random string; signs the session cookie |
| `ONECLAW_AGENT_ID` | from `~/.clawkey/agent.json` |
| `ONECLAW_AGENT_API_KEY` | from `~/.clawkey/agent.json` |
| `CLAWKEY_VAULT_ID` | from `~/.clawkey/config.json`. Required: resolving the vault by name would try to cache the id to a read-only disk |

Miss any and the function answers `503` naming the ones it wants. Try it before
you push:

```bash
CLAWKEY_BUILD=live node build-static.mjs dist-live
CLAWKEY_WEB_PASSWORD=… CLAWKEY_SESSION_SECRET=… ONECLAW_AGENT_ID=… \
ONECLAW_AGENT_API_KEY=… CLAWKEY_VAULT_ID=… \
  node demo/serve-dist.mjs 7433 --dir dist-live --api
```

### A smaller blast radius

```bash
clawkey pair --read-only
```

Asks 1Claw for a second agent, `clawkey-readonly`, granted `read` on the same
folder and nothing else. Approve it the same way. It does **not** become this
machine's identity: it is written to `~/.clawkey/agent-readonly.json` and your
own credentials and config are left untouched, because this key is meant for
somewhere else.

```bash
cat ~/.clawkey/agent-readonly.json     # the two values to paste into Netlify
```

Give the deployment that key and the worst anyone past the password can do is
read. The dashboard notices: `state` reports what the key is actually granted,
the badge reads **Read only** instead of Live, and New credential, Rotate,
Disable and Delete are not drawn at all, rather than drawn and then refused. If
the grants cannot be read the dashboard assumes full access, since hiding
controls on a guess is worse than letting the vault say no.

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

Generates an Ed25519 identity, enrolls an agent named `clawkey`, and requests
exactly one grant: **read, write and delete on `apikeys/**` in your `default`
vault**.

```
  Pairing "clawkey" with 1Claw
  asking for  apikeys/** in vault default (read, write, delete)

  1. Open the approval page:

      https://1claw.co/approve/…

  2. Check this fingerprint matches, then approve:

      SHA256:kR0p…

  Waiting…
```

Confirm the fingerprint matches your terminal, then approve. The CLI collects
its API key by polling; it is never emailed, pasted or printed, and lands in
`~/.clawkey/agent.json` at mode `600`.

> Already have an agent? Export `ONECLAW_AGENT_ID` and `ONECLAW_AGENT_API_KEY`
> and skip pairing. `clawkey` prefers the environment over the file, which is
> what CI should use.

### 2. Choose the vault and folder

```bash
clawkey init                          # interactive
clawkey init --vault default --prefix apikeys/
```

`clawkey get ../weather/key` is refused by the CLI before it reaches the
network, and by the 1Claw policy again on the server.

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
| `clawkey pair [name] [--read-only]` | Pair this machine; you approve the fingerprint in a browser. `--read-only` asks for a key that can look but not change anything |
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

Three ways to supply a value, none of which puts it in your shell history:

```bash
clawkey add openai/prod --every 90 --note "personal account"
#   Value for openai/prod: ••••••••••••••••     ← typed, not echoed

pbpaste | clawkey add stripe/test --stdin --every 180

clawkey add internal/webhook --generate --length 48 --charset base64
```

`--every <days>` sets the rotation period `list` and `doctor` report against.
Without it the credential shows `no policy` and is never flagged.

### Reading

```bash
clawkey get openai/prod                 # masked preview + metadata
clawkey get openai/prod --reveal        # prints the value
clawkey get openai/prod --copy          # clipboard, nothing printed
clawkey get openai/prod --version 2     # an older version

export OPENAI_API_KEY="$(clawkey get openai/prod)"
```

Into a pipe, `get` writes the raw value with no trailing newline so command
substitution works. On a terminal you get a masked preview instead, since a
revealed key would otherwise sit in your scrollback forever.

### Rotating

```bash
clawkey rotate github/ci --generate --disable-old
```

```
  Rotating github/ci (live version is v3, last rotated 2m ago)

  ✓ github/ci  v3 → v4
  new value  ••••••••  (never seen by this process)
  origin     generated inside the vault (never left it)
  rollback   v3 still readable with clawkey get github/ci --version 3
  ✓ v3 disabled (kept for audit, no longer readable)
```

The old version stays readable until you disable it. That is the point: rotate
first, update the provider, confirm the new key works, *then* retire the old one.

```bash
clawkey rotate stripe/live                      # prompts for the new value
stripe api-keys create | clawkey rotate stripe/live --stdin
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

Without `:VAR` the name is derived from the credential (`openai/prod` →
`OPENAI_PROD`). The values exist only in the child process's environment:
no `.env` is written and nothing is printed.

## How 1Claw is used

1Claw is the whole storage layer. `clawkey` has no database, no cache and no key
file of its own: every read and write goes to the vault, and nothing is kept
between commands.

**Pairing.** `clawkey pair` generates an Ed25519 keypair locally, sends 1Claw
the public half with the access it wants, and prints a fingerprint and an
approval URL ([`src/commands/setup.mjs`](src/commands/setup.mjs)). It polls
until you approve, then collects its own API key over the wire. The private key
stays in `~/.clawkey/identity.pem` at mode `600`.

**The grant is the entire boundary**, fixed at pairing time:

```js
{ vault: "default", path: "apikeys/**", permissions: ["read", "write", "delete"] }
```

Credentials elsewhere in the same vault are invisible to this agent. `list`
cannot see them and `rm` cannot touch them.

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

`rotateGenerate` is the default because it creates the new value **inside the
vault**: it never travels to your machine, your terminal or your shell history.
`clawkey` only generates locally when you change metadata at the same time,
since that needs a round trip anyway.

**The rotation schedule is clawkey's idea, stored in 1Claw.** The vault has no
concept of "replace this every 90 days", so it lives as metadata
(`rotate_every_days`, `service`, `note`, `managed_by`) on the secret, and
[`src/rotation.mjs`](src/rotation.mjs) computes amber and red from `rotated_at`.
Because it travels with the secret, a second machine sees the same schedule with
nothing to sync.

**One quirk.** `secrets.list()` returns one row per *version*, not per path, so
five credentials with history arrive as twenty rows. `listEntries()` in
[`src/client.mjs`](src/client.mjs) groups them by path.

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

## Demo footage

`demo/video/` holds a 60 second explainer and a 20 second trailer. The terminal
in them is a real session: `record.py` runs `demo/video-session.txt` in a pty
against your vault and the video replays that transcript. Its writes go to a
throwaway credential the last line deletes.

```bash
sh demo/seed.sh seed                              # known state to film
python3 demo/record.py demo/video-session.txt demo/video/session.json
node demo/video/capture.mjs                       # dashboard screenshots
node demo/video/make-video.mjs explainer          # and `trailer`
```

The edit and every caption is `demo/video/shots.mjs`. The home directory and any
vault or agent UUID are masked before reaching a frame. Needs Python 3, ffmpeg
and Chrome.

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
demo/seed.sh             put the vault folder into a good state for a take
demo/record.py           record a real shell session into a timed transcript
demo/video/              the two videos, their edit, and how they were made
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
