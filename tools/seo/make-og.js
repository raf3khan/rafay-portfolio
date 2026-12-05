// Renders the 1200x630 social share images in og/ from tools/seo/og-cards.json.
// Run from anywhere: node tools/seo/make-og.js  (needs Playwright with Chromium).
// It serves the repo root on a local port, because the cards load the site's own fonts (/fonts)
// and the ASCII rocket hero (/hero) exactly as the live page does.
// "home" uses og-home.html (name, headline, proof points; edit that file to change it).
// Every other entry uses og-card.html. To add a tool: add an entry to og-cards.json, run this, commit og/<name>.png.
const { chromium } = require("playwright");
const http = require("http");
const fs = require("fs");
const path = require("path");
const cards = require("./og-cards.json");
const root = path.join(__dirname, "..", "..");
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2", ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png" };
const server = http.createServer((req, res) => {
  const p = path.normalize(path.join(root, decodeURIComponent(req.url.split("?")[0])));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
const only = process.argv.slice(2);
server.listen(0, "127.0.0.1", async () => {
  const base = "http://127.0.0.1:" + server.address().port + "/tools/seo/";
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  for (const [name, c] of Object.entries(cards)) {
    if (only.length && !only.includes(name)) continue;
    await page.goto(name === "home" ? base + "og-home.html" : base + "og-card.html?" + new URLSearchParams(c));
    await page.waitForSelector("body[data-ready]", { timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(root, "og", name + ".png") });
    console.log("og/" + name + ".png");
  }
  await browser.close();
  server.close();
});
