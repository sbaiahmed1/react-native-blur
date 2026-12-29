// Runs the lens probe in several Chrome builds to find the oldest one whose
// backdrop-filter bends the backdrop.
// Usage: node chrome-floor.mjs <probe url> <chrome executable>...
import { chromium } from 'playwright';
import { PNG } from 'pngjs';

const [url, ...executables] = process.argv.slice(2);

function changed(a, b, region) {
  let hits = 0;
  let total = 0;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      if (!region(x / a.width, y / a.height)) continue;
      total++;
      const i = (y * a.width + x) * 4;
      const d =
        Math.abs(a.data[i] - b.data[i]) +
        Math.abs(a.data[i + 1] - b.data[i + 1]) +
        Math.abs(a.data[i + 2] - b.data[i + 2]);
      if (d > 48) hits++;
    }
  }
  return total ? Math.round((1000 * hits) / total) / 10 : 0;
}
// The probe's stage is 300x200 with a 220x120 glass at 40,40 and a 28px rim.
const inGlass = (u, v) => u > 40 / 300 && u < 260 / 300 && v > 40 / 200 && v < 160 / 200;
const inMiddle = (u, v) => u > 72 / 300 && u < 228 / 300 && v > 72 / 200 && v < 128 / 200;
const rim = (u, v) => inGlass(u, v) && !inMiddle(u, v);

const cases = ['blur', 'bdLensPngDefault', 'bdLensChain', 'mirrorPngDefault'];
for (const executablePath of executables) {
  let browser;
  try {
    browser = await chromium.launch({ executablePath });
  } catch (error) {
    console.log(executablePath, 'did not launch:', String(error).split('\n')[0]);
    continue;
  }
  const page = await browser.newPage({
    viewport: { width: 1280, height: 1000 },
    deviceScaleFactor: 2,
  });
  await page.goto(`${url}?only=ref,${cases.join(',')}`);
  await page.waitForTimeout(800);
  const version = browser.version();
  const shot = async (id) =>
    PNG.sync.read(await page.locator(`#stage-${id}`).screenshot());
  const reference = await shot('ref');
  const row = [];
  for (const id of cases) {
    const image = await shot(id);
    row.push(`${id} rim ${changed(image, reference, rim)}% middle ${changed(image, reference, inMiddle)}%`);
  }
  console.log(`Chrome ${version}: ${row.join(' | ')}`);
  await browser.close();
}
