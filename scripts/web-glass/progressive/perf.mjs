// Times the frames of lists scrolling under ProgressiveBlurView in Chrome.
// One view is a phone-wide header of 390 x 260 px at 2 device px per px. A
// desktop GPU draws one of them in a fraction of a frame, so the page draws
// many, until the frames take longer than the display allows: the frame time
// then follows the number of blur layers on screen.
// Usage: node perf.mjs [--src folder] [--headed] [--port n]
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { buildLab, sourceFlag } from './build.mjs';
import { startServer } from './serve.mjs';

/** The frame times of each case, in ms. A case is { amount, copies, blur }. */
export async function measureFrames(
  cases,
  { src, headed = false, port = 8837, scale = 2 } = {}
) {
  const server = await startServer(await buildLab(src), port);
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: !headed,
  });
  const results = [];
  try {
    for (const item of cases) {
      const page = await browser.newPage({
        viewport: {
          width: 390 * Math.min(item.copies, 8),
          height: 260 * Math.ceil(item.copies / 8),
        },
        deviceScaleFactor: scale,
      });
      const query = new URLSearchParams({
        amount: String(item.amount ?? 20),
        copies: String(item.copies),
        blur: item.blur === false ? '0' : '1',
        curve: item.curve ?? 'easeIn',
      });
      await page.goto(`http://localhost:${port}/perf.html?${query}`);
      await page.waitForFunction(() => window.__perf !== undefined, undefined, {
        timeout: 120000,
      });
      results.push({ ...item, ...(await page.evaluate(() => window.__perf)) });
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--port');
  const cases = [];
  for (const copies of [8, 32, 64]) {
    cases.push({ copies, blur: false });
    for (const amount of [4, 10, 20, 48, 80]) cases.push({ copies, amount });
  }
  const results = await measureFrames(cases, {
    src: sourceFlag(),
    headed: process.argv.includes('--headed'),
    port: at < 0 ? undefined : Number(process.argv[at + 1]),
  });
  for (const result of results) {
    console.log(
      `${String(result.copies).padStart(2)} views  ${result.blur === false ? 'no blur   ' : `amount ${String(result.amount).padStart(3)}`}` +
        `  ${String(result.layers).padStart(3)} layers  mean ${result.mean.toFixed(2).padStart(6)} ms` +
        `  median ${result.median.toFixed(2).padStart(6)} ms  95th ${result.p95.toFixed(2).padStart(6)} ms`
    );
  }
}
