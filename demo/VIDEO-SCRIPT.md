# clawkey — 2 minute demo script

Seven scenes, about 1:55 with natural pauses. There is a 90-second cut at the
bottom if you need it shorter.

Narration is written to be spoken, not read out word for word — say it your way.
Commands are exact: copy them.

---

## Before you hit record

```bash
cd path/to/clawkey
clawkey doctor            # everything should be green
sh demo/seed.sh seed      # only if apikeys/ is empty — it is already seeded
```

- **Terminal**: ~96 columns, font bumped up (14–16pt), dark theme. `clear` before you start.
- **Browser**: have the dashboard open on a second tab but *not* on screen yet —
  `clawkey serve --open` prints a URL with a one-time token in it.
- **Everything in `apikeys/` is a generated placeholder**, not a real provider
  key, so nothing on screen is sensitive. Even so, don't press **Reveal** or run
  `--reveal` on camera — the habit is the thing you're demonstrating.
- Two things rotate on camera: `openai/prod` in scene 4 (command line) and
  `github/ci` in scene 6 (dashboard), so both move to v2. To record a second
  take, either let them go to v3 or run `sh demo/seed.sh clean` and seed again.
- `github/ci` is on a one-day schedule, so it is the row that carries the colour
  in scenes 2 and 6. Nothing else rotates it before then — keep it that way.

---

## Scene 1 — the problem · 0:00–0:10

**Screen:** empty terminal.

> API keys normally live in a `.env` file. Plain text, on every machine, no
> history, and no idea when you last rotated them. This puts them in a vault
> instead — and the vault is the only place they exist.

---

## Scene 2 — what's in the vault · 0:10–0:25

```bash
clawkey list
```

> One folder — `apikeys` — inside my 1Claw vault. Five credentials: the live
> version, when each was last rotated, and when the next rotation is due.
> `github/ci` is on a daily schedule, so it's already flagged.

**Point at:** the amber `! due in 1d` row, and the summary line at the bottom.

---

## Scene 3 — adding one · 0:25–0:42

```bash
clawkey add cloudflare/dns --every 60 --note "zone edit token"
```

At the prompt, type this and press Enter — it will come out as dots:

```
cf_live_8Qz4Rm2tKpW7bXnD
```

> The value is typed at a prompt that doesn't echo. So it's not in my shell
> history, not in a file, and not in this recording. It goes straight into the
> vault, and I get back a masked confirmation and a rotation schedule.

If you fumble it, **backspace works** — hold it down to clear the line and start
the value again. Arrow keys do nothing, on purpose, so they cannot corrupt what
you have typed. The character count in the confirmation should read `24 chars`;
if it doesn't, you typed something extra — delete it and retake:
`clawkey rm cloudflare/dns --yes`.

**Point at:** `typed (not echoed)` and `rotate every 60 days`.

---

## Scene 4 — rotation, the main beat · 0:42–1:08

```bash
clawkey rotate openai/prod --generate --disable-old
```

> This is the part that matters. With `--generate`, the new key is created
> *inside* the vault — it never travels to this machine, so this process never
> sees it. v1 becomes v2, and v1 is disabled but kept for the audit trail.
>
> Without `--disable-old` the old version stays readable, which is the point:
> you rotate, update the provider, confirm the new key works, and only then
> retire the old one.

```bash
clawkey history openai/prod
```

> Every rotation leaves a version behind.

---

## Scene 5 — actually using a key · 1:08–1:25

```bash
clawkey exec -s openai/prod:OPENAI_API_KEY -- node -e "console.log('key length:', process.env.OPENAI_API_KEY.length)"
```

> And to use one: `clawkey exec` fetches it and puts it in the child process's
> environment, and nowhere else. No `.env` file is written, nothing is printed,
> and when the process exits the key is gone.

---

## Scene 6 — the dashboard · 1:25–1:50

**Switch to the browser.**

> Same vault folder, in a browser. One row per credential, and the counts down
> the left are by rotation status. `github/ci` — the one on a daily schedule —
> is the row that's flagged.

**Click the `github/ci` row.**

> Selecting one opens everything about it: how old it is against its policy, the
> version history, and the `exec` line for using it without copying it anywhere.

**Click `Rotate` in the pane, leave "Generate a new random value" selected, tick
"Disable v1 once the new one is live", confirm.**

> And this strip along the bottom is the honest part. Every button prints the
> actual 1Claw call it just made — there's `secrets.rotateGenerate`, there's
> `secrets.disableVersion`. You're watching the vault operation, not a mock-up.

**Point at:** the row's pill turning green, the count on the left dropping to
zero, and the Activity lines arriving as you click.

---

## Scene 7 — close · 1:50–2:00

**Back to the terminal.**

```bash
clawkey doctor
```

> And `doctor` shows what this machine's agent is actually allowed to reach —
> one policy, one folder — plus anything overdue. It exits non-zero when
> something is, so it can run from a login script and nag me.

---

## The 90-second cut

Drop scene 1 (open on `clawkey list` instead) and `clawkey history` from scene 4.
Order: **list → add → rotate → exec → dashboard**, and end on the dashboard
rather than `doctor`.

---

## If something goes wrong on camera

| What you see | Why | Fix |
|---|---|---|
| `already exists at v1` on `add` | you recorded a take already | `clawkey rm cloudflare/dns --yes`, or use another name |
| the confirmation says the wrong character count | a stray keystroke went in | `clawkey rm cloudflare/dns --yes` and retake |
| `bad or missing token` in the browser | the page was reloaded by hand | use the `?t=…` URL from the terminal again |
| `policy` error on any command | the agent's grant doesn't cover that path | `clawkey doctor` shows the policy it has |
| the rotation column is all green | everything was seeded today | expected — `github/ci` is the only one on a short schedule, and it is the row scene 6 rotates |
| `github/ci` is already green in scene 6 | something rotated it before the dashboard scene | `sh demo/seed.sh clean && sh demo/seed.sh seed`, then start again |
