// Screenshots a set of lab scenes in a browser and recovers the blur sigma
// along each one.
// Usage: node measure.mjs <chrome|firefox|webkit> <set> [--out file.json] [--shots dir] [--headed] [--port n] [--src folder]
import { chromium, webkit } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLab, sourceFlag } from './build.mjs';
import { launchFirefox } from './firefox.mjs';
import { printReport } from './report.mjs';
import { sceneQuery, sceneSize } from './scene.mjs';
import { startServer } from './serve.mjs';
import { scenesOf } from './sets.mjs';
import { locateStage, readPng, recoverSigma } from './sigma.mjs';

/**
 * The image px per CSS px a scene asks for with `scale`, else two while the
 * stage stays small. A Firefox window cannot be larger than the screen, and at
 * one image px per CSS px it is half as large on a Retina display.
 */
export const scaleFor = (scene) => {
  const { stageWidth, stageHeight } = sceneSize(scene);
  return scene.scale ?? (stageWidth <= 1100 && stageHeight <= 700 ? 2 : 1);
};

/**
 * Starts `engine` and returns `shoot(url, scene, file)`, which writes a
 * screenshot of the scene, with `version` and `close()`. Chrome draws
 * backdrop-filter headless. Playwright's WebKit does not, and it is not
 * Safari: use safari.mjs for that.
 */
export async function launch(engine, headed = false) {
  if (engine === 'firefox') {
    const browser = await launchFirefox({ headed });
    return {
      version: `${browser.version} ${await browser.compositor()}`,
      close: browser.close,
      shoot: (url, scene, file) => {
        const { stageWidth, stageHeight } = sceneSize(scene);
        return browser.shoot(
          url,
          stageWidth,
          stageHeight,
          file,
          scaleFor(scene)
        );
      },
    };
  }
  const browser =
    engine === 'chrome'
      ? await chromium.launch({ channel: 'chrome', headless: !headed })
      : await webkit.launch({ headless: !headed });
  return {
    version: browser.version(),
    close: () => browser.close(),
    async shoot(url, scene, file) {
      const { stageWidth, stageHeight } = sceneSize(scene);
      const page = await browser.newPage({
        viewport: { width: stageWidth, height: stageHeight },
        deviceScaleFactor: scaleFor(scene),
        colorScheme: 'light',
      });
      try {
        await page.goto(url);
        await page.waitForFunction(() => window.__ready === true);
        await page.waitForTimeout(250);
        await page.screenshot({ path: file });
      } finally {
        await page.close();
      }
    },
  };
}

/** Screenshots `scene` with `browser` and returns the sigma at `count` lines along it. */
export async function measureScene(browser, base, scene, file, count) {
  await browser.shoot(`${base}/lab.html?${sceneQuery(scene)}`, scene, file);
  const image = readPng(file);
  const located = locateStage(image, scene);
  if (!located || located.id !== scene.id)
    throw new Error(`scene ${scene.id} is not in ${file}`);
  return {
    scene,
    scale: located.scale,
    found: located.engine,
    rows: recoverSigma(image, scene, { located, count }),
  };
}

/** Measures `scenes` in `engine` and returns the run. */
export async function measure(
  engine,
  scenes,
  { headed = false, port = 8831, shots, name = 'scenes', src, count } = {}
) {
  const dir =
    shots ?? fs.mkdtempSync(path.join(os.tmpdir(), 'progressive-shots-'));
  fs.mkdirSync(dir, { recursive: true });
  const server = await startServer(await buildLab(src), port);
  const browser = await launch(engine, headed);
  const results = [];
  try {
    for (const scene of scenes) {
      const file = path.join(dir, `${engine}-${name}-${scene.id}.png`);
      results.push(
        await measureScene(
          browser,
          `http://localhost:${port}`,
          scene,
          file,
          count
        )
      );
    }
  } finally {
    await browser.close();
    server.close();
  }
  return {
    engine,
    version: browser.version,
    headed,
    found: results[0]?.found,
    set: name,
    results,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [engine, set] = process.argv.slice(2);
  const flag = (name) => {
    const at = process.argv.indexOf(name);
    return at < 0 ? undefined : process.argv[at + 1];
  };
  const run = await measure(engine, scenesOf(set), {
    headed: process.argv.includes('--headed'),
    port: Number(flag('--port') ?? 8831),
    shots: flag('--shots'),
    name: set,
    src: sourceFlag(),
  });
  const out = flag('--out');
  if (out) fs.writeFileSync(out, JSON.stringify(run));
  printReport(run);
}
