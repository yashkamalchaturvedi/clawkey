#!/usr/bin/env node
// Save a PNG of the dashboard for the README.
//   node demo/shot.mjs "http://127.0.0.1:7420/?t=…" demo/dashboard.png
import puppeteer from "puppeteer-core";

const [, , url, out = "demo/dashboard.png", height = "900"] = process.argv;
if (!url) {
  console.error('usage: node demo/shot.mjs "<dashboard url with ?t=…>" [out.png]');
  process.exit(1);
}

const browser = await puppeteer.launch({
  executablePath:
    process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  args: ["--hide-scrollbars", "--font-render-hinting=none"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1340, height: Number(height), deviceScaleFactor: 2 });
await page.goto(url, { waitUntil: "networkidle0" });
await page.evaluate(() => new Promise((r) => setTimeout(r, 450)));
await page.screenshot({ path: out });
await browser.close();
console.log(`saved ${out}`);
