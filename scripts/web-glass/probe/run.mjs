// Loads the probe page in each Playwright engine and reports, per case, how many
// pixels of the glass rim and of its middle differ from the no-glass reference.
import { chromium, firefox, webkit } from 'playwright';
import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';

const url = process.argv[2] ?? 'http://localhost:8765/index.html';
const outDir = path.resolve('shots');
fs.mkdirSync(outDir, { recursive: true });
const engines = { chromium, firefox, webkit };
const only = process.argv[3]?.split(',');

function diff(a, b, region) {
  let changed = 0, total = 0;
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
    if (!region(x / a.width, y / a.height)) continue;
    total++;
    const i = (y * a.width + x) * 4;
    const d = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
    if (d > 48) changed++;
  }
  return total ? Math.round((1000 * changed) / total) / 10 : 0;
}
// Stage is 300x200, glass 220x120 at 40,40 with a 28px bezel.
const inGlass = (u, v) => u > 40 / 300 && u < 260 / 300 && v > 40 / 200 && v < 160 / 200;
const inMiddle = (u, v) => u > 72 / 300 && u < 228 / 300 && v > 72 / 200 && v < 128 / 200;
const rim = (u, v) => inGlass(u, v) && !inMiddle(u, v);
const outside = (u, v) => !(u > 8 / 300 && u < 292 / 300 && v > 8 / 200 && v < 192 / 200);

for (const [name, type] of Object.entries(engines)) {
  if (only && !only.includes(name)) continue;
  let browser;
  try {
    const ffHome = path.resolve('ffhome');
    fs.mkdirSync(path.join(ffHome, 'Library'), { recursive: true });
    browser = await type.launch(
      name === 'chromium' && process.env.CHROME_CHANNEL
        ? { channel: process.env.CHROME_CHANNEL }
        : name === 'firefox'
          ? { env: { ...process.env, HOME: ffHome, CFFIXED_USER_HOME: ffHome } }
          : {}
    );
  } catch (e) {
    console.log(name, 'launch failed:', String(e).split('\n')[0]);
    continue;
  }
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2 });
  await page.goto(url);
  await page.waitForTimeout(800);
  const info = await page.evaluate(() => window.__probe);
  await page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: true });
  const ids = await page.$$eval('.stage', (els) => els.map((e) => e.id.replace('stage-', '')));
  const shots = {};
  for (const id of ids) {
    const buf = await page.locator(`#stage-${id}`).screenshot();
    shots[id] = PNG.sync.read(buf);
  }
  console.log(`\n== ${name}  ${info.ua}`);
  console.log(JSON.stringify({ ...info, ua: undefined }));
  for (const id of ids) {
    if (id === 'ref') continue;
    console.log(
      id.padEnd(16),
      'rim', String(diff(shots[id], shots.ref, rim)).padStart(5) + '%',
      ' middle', String(diff(shots[id], shots.ref, inMiddle)).padStart(5) + '%',
      ' outside', String(diff(shots[id], shots.ref, outside)).padStart(5) + '%'
    );
  }
  await browser.close();
}
