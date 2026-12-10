#!/usr/bin/env node
// Turn a recorded session (demo/record.py) into an animated GIF.
//
//   node demo/make-gif.mjs demo/session.json demo/clawkey-demo.gif
//
// Replays the transcript through the terminal emulator, snapshots the screen at
// a fixed frame rate, screenshots each frame with the installed Chrome, and
// assembles them with ffmpeg.

import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { Terminal } from "./terminal.mjs";

const [, , inputPath = "demo/session.json", outputPath = "demo/clawkey-demo.gif"] = process.argv;

const FPS = Number(process.env.DEMO_FPS ?? 10);
// Long quiet gaps (API round trips, reading pauses) are capped so the GIF stays
// short without speeding up the typing.
const MAX_GAP = Number(process.env.DEMO_MAX_GAP ?? 2.0);
const SCALE = 2;
const CHROME =
  process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const FRAME_DIR = join(process.env.TMPDIR ?? "/tmp", "clawkey-frames");

const transcript = JSON.parse(readFileSync(inputPath, "utf8"));
const { cols, rows } = transcript;

let shift = 0;
let previousTime = 0;
const events = transcript.events.map(([at, data]) => {
  const gap = at - previousTime;
  if (gap > MAX_GAP) shift += gap - MAX_GAP;
  previousTime = at;
  return [Number((at - shift).toFixed(3)), data];
});
console.log(
  `transcript ${transcript.events.at(-1)?.[0] ?? 0}s → ${events.at(-1)?.[0] ?? 0}s after capping gaps at ${MAX_GAP}s`,
);

// ── 1. Replay into one snapshot per frame ────────────────────────────────────
const term = new Terminal(cols, rows);
const duration = (events.at(-1)?.[0] ?? 0) + 1.6; // hold the last screen
const frames = [];
let cursor = 0;
for (let frame = 0; frame <= Math.ceil(duration * FPS); frame++) {
  const t = frame / FPS;
  while (cursor < events.length && events[cursor][0] <= t) {
    term.write(events[cursor][1]);
    cursor++;
  }
  frames.push(term.snapshot());
}
console.log(`${frames.length} frames (${(frames.length / FPS).toFixed(1)}s at ${FPS} fps)`);

// ── 2. Render each frame with Chrome ─────────────────────────────────────────
const escapeHtml = (s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function frameHtml(snapshot) {
  const body = snapshot
    .map((runs) =>
      runs.length === 0
        ? "<div class=l>&nbsp;</div>"
        : "<div class=l>" +
          runs
            .map((run) => {
              const style = [
                run.fg ? `color:${run.fg}` : "",
                run.bold ? "font-weight:600" : "",
                run.dim ? "opacity:.55" : "",
              ]
                .filter(Boolean)
                .join(";");
              const text = escapeHtml(run.text).replace(/ /g, "&nbsp;");
              return style ? `<span style="${style}">${text}</span>` : text;
            })
            .join("") +
          "</div>",
    )
    .join("");
  return body;
}

const shell = `<!doctype html><meta charset=utf-8><style>
  html,body{margin:0;background:#0b0e14;}
  .win{width:${Math.round(cols * 8.43) + 48}px;background:#0d1117;border-radius:10px;
       box-shadow:0 0 0 1px #21262d;overflow:hidden;font-synthesis:none}
  .bar{height:30px;background:#161b22;display:flex;align-items:center;padding:0 12px;gap:7px;
       border-bottom:1px solid #21262d}
  .dot{width:11px;height:11px;border-radius:50%}
  .t{margin-left:10px;color:#6e7681;font:600 11.5px -apple-system,sans-serif;letter-spacing:.3px}
  .scr{padding:14px 24px 16px;height:${rows * 20}px;box-sizing:content-box}
  .l{font:14px/20px Menlo,"SF Mono",monospace;color:#c9d1d9;white-space:pre;
     height:20px;letter-spacing:0;font-variant-ligatures:none}
</style>
<div class=win>
  <div class=bar>
    <div class=dot style=background:#ff5f57></div>
    <div class=dot style=background:#febc2e></div>
    <div class=dot style=background:#28c840></div>
    <div class=t>clawkey — api keys in the 1Claw vault</div>
  </div>
  <div class=scr id=scr></div>
</div>`;

rmSync(FRAME_DIR, { recursive: true, force: true });
mkdirSync(FRAME_DIR, { recursive: true });

if (!existsSync(CHROME)) {
  console.error(`Chrome not found at ${CHROME} — set CHROME_PATH.`);
  process.exit(1);
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  args: ["--force-device-scale-factor=" + SCALE, "--hide-scrollbars", "--font-render-hinting=none"],
});
const page = await browser.newPage();
await page.setViewport({
  width: Math.round(cols * 8.43) + 48,
  height: rows * 20 + 30 + 30,
  deviceScaleFactor: SCALE,
});
await page.setContent(shell);
const target = await page.$(".win");

let previous = null;
let reused = 0;
for (const [index, snapshot] of frames.entries()) {
  const html = frameHtml(snapshot);
  const file = join(FRAME_DIR, `f${String(index).padStart(5, "0")}.png`);
  if (html === previous?.html) {
    writeFileSync(file, readFileSync(previous.file));
    reused++;
    continue;
  }
  await page.evaluate((h) => {
    document.getElementById("scr").innerHTML = h;
  }, html);
  await target.screenshot({ path: file });
  previous = { html, file };
  if (index % 25 === 0) process.stdout.write(`\r  rendered ${index + 1}/${frames.length}`);
}
process.stdout.write(`\r  rendered ${frames.length}/${frames.length} (${reused} unchanged)\n`);
await browser.close();

// ── 3. Assemble with ffmpeg ─────────────────────────────────────────────────
const width = Math.round(cols * 8.43) + 48;
const filters =
  `scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];` +
  `[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`;

const ff = spawnSync(
  "ffmpeg",
  ["-y", "-framerate", String(FPS), "-i", join(FRAME_DIR, "f%05d.png"),
   "-filter_complex", filters, "-loop", "0", outputPath],
  { encoding: "utf8" },
);
if (ff.status !== 0) {
  console.error(ff.stderr?.slice(-2000));
  process.exit(1);
}
const size = spawnSync("du", ["-h", outputPath], { encoding: "utf8" }).stdout.trim();
console.log(`\n  ${outputPath} ${size.split("\t")[0]}\n`);
