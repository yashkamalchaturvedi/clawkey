#!/usr/bin/env node
// Build the explainer and the trailer from real footage.
//
//   node demo/video/make-video.mjs explainer
//   node demo/video/make-video.mjs trailer
//
// Every frame is composed in Chrome, so the captions and the brand frame use
// the same typography as the site and no ffmpeg font handling is involved.
// Terminal scenes are replayed from a transcript that demo/record.py captured
// from a real shell; dashboard scenes are screenshots of the real dashboard.

import { mkdirSync, rmSync, existsSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { Terminal } from "../terminal.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const W = 1920, H = 1080, FPS = 30;
const WORK = join(process.env.TMPDIR ?? "/tmp", "clawkey-video");

const which = process.argv[2] ?? "explainer";
const { shots, out } = (await import(`./shots.mjs`)).default(which);

if (!existsSync(CHROME)) { console.error(`Chrome not found at ${CHROME}. Set CHROME_PATH.`); process.exit(1); }

const logoSvg = readFileSync(join(ROOT, "web", "logo.svg"), "utf8");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// ── the stage every frame is drawn on ────────────────────────────────────────
const STAGE_CSS = `
  @font-face { font-family: x; src: local("SF Pro Text"), local("Helvetica Neue"); }
  *{box-sizing:border-box} html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden}
  body{background:#0b0d10;font-family:-apple-system,"SF Pro Text","Helvetica Neue",sans-serif;
       -webkit-font-smoothing:antialiased}
  .brandbar{position:absolute;top:44px;left:64px;display:flex;align-items:center;gap:13px;z-index:5}
  .brandbar svg{width:30px;height:30px;display:block}
  .brandbar b{font-size:21px;font-weight:600;color:#e6e9ef;letter-spacing:-.01em}
  .chapter{position:absolute;top:50px;right:64px;z-index:5;font-size:14px;font-weight:600;
           letter-spacing:.13em;text-transform:uppercase;color:#5b6472}
  .stage{position:absolute;inset:110px 64px 230px;display:flex;align-items:center;justify-content:center}
  .stage img{max-width:100%;max-height:100%;border-radius:12px;display:block;
             box-shadow:0 26px 70px rgba(0,0,0,.6),0 0 0 1px #20242c}
  .cap{position:absolute;left:64px;right:64px;bottom:96px;z-index:5}
  .cap .big{font-size:40px;line-height:1.26;font-weight:600;letter-spacing:-.02em;color:#f2f5f9;max-width:1500px}
  .cap .small{margin-top:14px;font-size:23px;line-height:1.45;color:#98a2b1;max-width:1360px}
  .rule{position:absolute;left:64px;right:64px;bottom:64px;height:3px;background:#1b1f26;z-index:5}
  .rule i{display:block;height:3px;background:linear-gradient(90deg,#5eead4,#3b82f6)}
  /* title and end cards */
  .card{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;
        justify-content:center;gap:26px;text-align:center;padding:0 140px}
  .card svg{width:112px;height:112px}
  .card h1{margin:0;font-size:68px;font-weight:600;letter-spacing:-.035em;color:#f2f5f9;line-height:1.1}
  .card p{margin:0;font-size:29px;line-height:1.45;color:#98a2b1;max-width:1180px}
  .card .url{margin-top:10px;font:500 24px ui-monospace,Menlo,monospace;color:#5eead4}
  /* terminal window */
  .win{background:#0d1117;border-radius:12px;box-shadow:0 26px 70px rgba(0,0,0,.6),0 0 0 1px #21262d;
       overflow:hidden;font-synthesis:none}
  .bar{height:38px;background:#161b22;display:flex;align-items:center;padding:0 16px;gap:9px;
       border-bottom:1px solid #21262d}
  .dot{width:13px;height:13px;border-radius:50%}
  .tt{margin-left:12px;color:#6e7681;font:600 14px -apple-system,sans-serif;letter-spacing:.3px}
  .scr{padding:18px 26px 20px}
  .l{font:17px/25px Menlo,"SF Mono",monospace;color:#c9d1d9;white-space:pre;height:25px;
     font-variant-ligatures:none}
`;

function chrome(parts) {
  return `<!doctype html><meta charset=utf-8><style>${STAGE_CSS}</style><body>${parts}</body>`;
}
const brandBar = (chapter) =>
  `<div class=brandbar>${logoSvg}<b>clawkey</b></div>` +
  (chapter ? `<div class=chapter>${esc(chapter)}</div>` : "");
const captionBlock = (caption, sub) =>
  caption ? `<div class=cap><div class=big>${esc(caption)}</div>${sub ? `<div class=small>${esc(sub)}</div>` : ""}</div>` : "";
const progressRule = (pct) => `<div class=rule><i style="width:${Math.round(pct * 100)}%"></i></div>`;

function cardHtml(shot) {
  return chrome(`<div class=card>${logoSvg}<h1>${esc(shot.headline)}</h1>
    ${shot.sub ? `<p>${esc(shot.sub)}</p>` : ""}
    ${shot.url ? `<div class=url>${esc(shot.url)}</div>` : ""}</div>`);
}
function shotHtml(shot, imgDataUri, pct) {
  return chrome(
    brandBar(shot.chapter) +
    `<div class=stage><img src="${imgDataUri}"></div>` +
    captionBlock(shot.caption, shot.sub) + progressRule(pct),
  );
}
function terminalHtml(shot, screenMarkup, cols, rows, pct) {
  const win = `<div class=win style="width:${Math.round(cols * 10.2) + 52}px">
      <div class=bar><div class=dot style=background:#ff5f57></div>
        <div class=dot style=background:#febc2e></div>
        <div class=dot style=background:#28c840></div>
        <div class=tt>clawkey</div></div>
      <div class=scr style="height:${rows * 25}px">${screenMarkup}</div></div>`;
  return chrome(brandBar(shot.chapter) + `<div class=stage>${win}</div>` +
    captionBlock(shot.caption, shot.sub) + progressRule(pct));
}

// These videos are meant to be published. The real session prints the home
// directory, which carries the account name, and the agent and vault UUIDs.
// Keep enough of each to look genuine, hide the rest.
const USER = (process.env.HOME ?? "").split("/").pop();
function redact(text) {
  let out = text;
  if (USER) out = out.split(`/Users/${USER}`).join("~");
  out = out.replace(/\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
                    (_, head) => `${head}-····-····-····-············`);
  return out;
}

function screenMarkup(snapshot) {
  return snapshot.map((runs) =>
    runs.length === 0 ? "<div class=l>&nbsp;</div>"
      : "<div class=l>" + runs.map((r) => {
          const style = [r.fg ? `color:${r.fg}` : "", r.bold ? "font-weight:600" : "", r.dim ? "opacity:.55" : ""]
            .filter(Boolean).join(";");
          const text = esc(redact(r.text)).replace(/ /g, "&nbsp;");
          return style ? `<span style="${style}">${text}</span>` : text;
        }).join("") + "</div>",
  ).join("");
}

// ── replay the recorded shell ────────────────────────────────────────────────
let transcript = null, replayFrames = null;
function loadTranscript() {
  if (transcript) return transcript;
  const path = join(HERE, "session.json");
  if (!existsSync(path)) { console.error(`no ${path}. Record it with demo/record.py first.`); process.exit(1); }
  transcript = JSON.parse(readFileSync(path, "utf8"));
  const term = new Terminal(transcript.cols, transcript.rows);
  replayFrames = [];
  let next = 0, i = 0;
  const end = transcript.events.at(-1)[0];
  while (next <= end + 0.001) {
    while (i < transcript.events.length && transcript.events[i][0] <= next) term.write(transcript.events[i++][1]);
    replayFrames.push({ at: next, snapshot: term.snapshot() });
    next = Number((next + 1 / FPS).toFixed(4));
  }
  return transcript;
}

rmSync(WORK, { recursive: true, force: true });
mkdirSync(WORK, { recursive: true });

const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new",
  args: [`--window-size=${W},${H}`, "--force-device-scale-factor=1", "--hide-scrollbars"] });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });

const totalSeconds = shots.reduce((n, s) => n + s.seconds, 0);
let elapsed = 0;
const sceneFiles = [];

for (const [index, shot] of shots.entries()) {
  const label = `${String(index + 1).padStart(2, "0")}`;
  const sceneMp4 = join(WORK, `scene-${label}.mp4`);
  const pctAt = (t) => (elapsed + t) / totalSeconds;

  if (shot.kind === "terminal") {
    loadTranscript();
    const dir = join(WORK, `t-${label}`); mkdirSync(dir, { recursive: true });
    const wanted = replayFrames.filter((f) => f.at >= shot.from && f.at < shot.from + shot.seconds);
    let n = 0;
    for (const f of wanted) {
      await page.setContent(terminalHtml(shot, screenMarkup(f.snapshot), transcript.cols, transcript.rows,
        pctAt(f.at - shot.from)), { waitUntil: "load" });
      await page.screenshot({ path: join(dir, `f-${String(n++).padStart(5, "0")}.png`) });
    }
    run(["-y", "-framerate", String(FPS), "-i", join(dir, "f-%05d.png"),
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", String(FPS), sceneMp4]);
    console.log(`  ${label} terminal  ${shot.seconds}s  ${n} frames  ${shot.caption ?? ""}`);
  } else {
    let html;
    if (shot.kind === "card") html = cardHtml(shot);
    else {
      const imgPath = join(HERE, "shots", shot.image);
      if (!existsSync(imgPath)) { console.error(`missing shot image: ${imgPath}`); process.exit(1); }
      const uri = "data:image/png;base64," + readFileSync(imgPath).toString("base64");
      html = shotHtml(shot, uri, pctAt(shot.seconds / 2));
    }
    const still = join(WORK, `s-${label}.png`);
    await page.setContent(html, { waitUntil: "load" });
    await page.screenshot({ path: still });
    run(["-y", "-loop", "1", "-i", still, "-t", String(shot.seconds),
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", String(FPS), sceneMp4]);
    console.log(`  ${label} ${shot.kind.padEnd(8)} ${shot.seconds}s  ${shot.caption ?? shot.headline ?? ""}`);
  }
  sceneFiles.push(sceneMp4);
  elapsed += shot.seconds;
}
await browser.close();

// ── join, then fade the very start and the very end ──────────────────────────
const listFile = join(WORK, "list.txt");
writeFileSync(listFile, sceneFiles.map((f) => `file '${f}'`).join("\n"));
const joined = join(WORK, "joined.mp4");
run(["-y", "-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", joined]);

const outPath = join(HERE, out);
run(["-y", "-i", joined, "-vf",
     `fade=t=in:st=0:d=0.5,fade=t=out:st=${(totalSeconds - 0.6).toFixed(2)}:d=0.6`,
     "-c:v", "libx264", "-profile:v", "high", "-crf", "20", "-pix_fmt", "yuv420p",
     "-movflags", "+faststart", "-r", String(FPS), outPath]);

console.log(`\n  ${out}  ${totalSeconds}s  ${(sizeOf(outPath) / 1e6).toFixed(1)} MB\n`);

function run(args) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args], { stdio: ["ignore", "inherit", "inherit"] });
  if (r.status !== 0) { console.error("ffmpeg failed:", args.join(" ")); process.exit(1); }
}
function sizeOf(p) { return readFileSync(p).length; }
