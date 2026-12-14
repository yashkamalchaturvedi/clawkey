# Narration

Two scripts, timed to the cuts that `make-video.mjs` produces. Both videos
already have the captions burned in, so this is here for a voice track, not a
subtitle file.

Read at a normal pace, around 150 words a minute. Each line is written to be
spoken inside its window with room to breathe, so if you land a second early,
let it sit rather than filling it.

If you re-record the voice over the top, the captions and the words will say
roughly the same thing but not identically. That is fine, and usually reads
better than a voice reading its own subtitles aloud.

---

## clawkey-explainer.mp4 (60.5s)

| In | Out | On screen | Say |
|---|---|---|---|
| 0:00 | 0:03 | Title card | *(let the card breathe, or:)* "This is clawkey." |
| 0:03 | 0:08 | `clawkey list` | "Your API keys live in one folder of a 1Claw vault. One command shows them, and how old each one is." |
| 0:08 | 0:15 | `clawkey add` | "Adding a credential asks the vault to generate the value. It is written straight into 1Claw, so it never sits in a file on your machine." |
| 0:15 | 0:22 | `clawkey rotate` | "Rotating works the same way. The replacement is made inside the vault, and the old version is kept rather than overwritten." |
| 0:22 | 0:27 | `clawkey history` | "That is deliberate. The old key stays readable until you disable it, which gives you time to roll back." |
| 0:27 | 0:33 | `clawkey exec` | "And when you need a key, exec hands it to one process as an environment variable. Nothing is copied, nothing is pasted." |
| 0:33 | 0:38 | 1Claw vault | "This is the vault those commands were talking to. A real one, with real secrets in it." |
| 0:38 | 0:43 | 1Claw agent | "And this is the identity clawkey signs with. One agent, created when you paired the machine." |
| 0:43 | 0:48 | Dashboard | "There is a dashboard over the same folder. Red means overdue, and the counts come from the schedule you set." |
| 0:48 | 0:52 | Activity log | "It names every call it makes to 1Claw as it makes it, so none of this is a black box." |
| 0:52 | 0:57 | `clawkey doctor` | "And doctor prints what this machine can actually reach: one vault, one folder, one policy you approved." |
| 0:57 | 1:00.5 | End card | "clawkey. It is on GitHub." |

## clawkey-trailer.mp4 (20s)

| In | Out | On screen | Say |
|---|---|---|---|
| 0:00 | 0:02.5 | Title card | "How old is your Stripe key?" |
| 0:02.5 | 0:07 | `clawkey list` | "clawkey keeps your API keys in a 1Claw vault, and tells you which ones are overdue." |
| 0:07 | 0:13 | `clawkey rotate` | "Rotating generates the new value inside the vault. It never touches your laptop." |
| 0:13 | 0:17 | 1Claw vault | "Because that is where your keys actually live." |
| 0:17 | 0:20 | End card | "clawkey, on GitHub." |

---

## Re-cutting

Both files are built from `demo/video/shots.mjs`, which indexes into
`demo/video/session.json`, a recording of a real shell session. To change the
wording on screen, edit the captions in `shots.mjs` and run:

    node demo/video/make-video.mjs explainer
    node demo/video/make-video.mjs trailer

To change what the terminal does, re-record first:

    python3 demo/record.py demo/video-session.txt demo/video/session.json

then correct the `from` offsets in `shots.mjs`, since they are timestamps into
that recording. The script prints each command's offset as it replays.

The home directory and any vault or agent UUID are masked at render time, in
`redact()` in `make-video.mjs` and `redactPage()` in `capture.mjs`. If you
re-shoot anything, check that masking still catches it before publishing.
