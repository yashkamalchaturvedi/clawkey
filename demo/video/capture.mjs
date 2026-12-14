#!/usr/bin/env node
// Screenshot the real dashboard for the videos.
//
//   node demo/video/capture.mjs
//
// Starts `clawkey serve` against the real vault, reads the one-time URL it
// prints, and photographs the pages the films need. Then does the same in
// --demo mode for the shots that would otherwise write to the vault.

import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const SHOTS = join(HERE, "shots");
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
mkdirSync(SHOTS, { recursive: true });

function startServer(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn("node", [join(ROOT, "bin", "clawkey.mjs"), "serve", ...args], { cwd: ROOT });
    let buf = "";
    const onData = (d) => {
      buf += d.toString();
      const m = buf.match(/https?:\/\/127\.0\.0\.1:\d+\/?\S*/);
      if (m) { proc.stdout.off("data", onData); resolve({ proc, url: m[0] }); }
    };
    proc.stdout.on("data", onData);
    proc.stderr.on("data", (d) => process.stderr.write(d));
    setTimeout(() => reject(new Error("server did not print a URL in 15s")), 15000);
  });
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new",
  args: ["--force-device-scale-factor=2", "--hide-scrollbars"] });

// The agent card prints the agent's full id, and these films get published.
// Shorten any UUID on the page to the same 8-character form the activity log
// already uses, so the shot stays real without handing out an identifier.
async function redactPage(page) {
  await page.evaluate(() => {
    const re = /\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const hits = [];
    while (walker.nextNode()) {
      re.lastIndex = 0;
      if (re.test(walker.currentNode.nodeValue)) hits.push(walker.currentNode);
    }
    for (const node of hits) {
      re.lastIndex = 0;
      node.nodeValue = node.nodeValue.replace(re, (_, head) => `${head}-····-····-····-············`);
    }
  });
}

async function shoot(page, name, clip) {
  await redactPage(page);
  await page.screenshot({ path: join(SHOTS, name), ...(clip ? { clip } : {}) });
  console.log("  " + name);
}

// ── the real vault ───────────────────────────────────────────────────────────
{
  const { proc, url } = await startServer(["--port", "7431"]);
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
  await page.goto(url, { waitUntil: "networkidle0" });
  await page.waitForSelector("#rows tr", { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 900));
  await shoot(page, "live-list.png");

  // the overdue credential, open
  const row = await page.$("#rows tr:nth-child(2) .cell-name");
  if (row) { await row.click(); await new Promise((r) => setTimeout(r, 900)); await shoot(page, "live-detail.png"); }

  // the activity log, which names each 1Claw call
  const log = await page.$(".activity");
  if (log) {
    const box = await log.boundingBox();
    if (box) await shoot(page, "live-activity.png", { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, 260) });
  }
  proc.kill();
  await page.close();
}

// ── demo mode, for anything that would write ─────────────────────────────────
{
  const { proc, url } = await startServer(["--demo", "--port", "7432"]);
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
  await page.goto(url, { waitUntil: "networkidle0" });
  await page.waitForSelector("#rows tr", { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 700));

  // open the overflow menu on the overdue row, then the rotate dialog
  const menuBtn = await page.$("#rows tr:nth-child(2) button[aria-label^='Actions']");
  if (menuBtn) {
    await menuBtn.click();
    await new Promise((r) => setTimeout(r, 450));
    await shoot(page, "demo-menu.png");
    const items = await page.$$("#menu button");
    if (items[0]) { await items[0].click(); await new Promise((r) => setTimeout(r, 650)); await shoot(page, "demo-rotate.png"); }
  }
  proc.kill();
  await page.close();
}

await browser.close();
console.log("\n  shots in demo/video/shots/");
