// Screenshots a set of lab scenes in Safari on a booted iOS simulator and
// recovers the blur sigma along each one. Playwright's WebKit draws no
// backdrop-filter headless and is not Safari, so this is the Safari check.
// Usage: node safari.mjs <udid> <set> [--out file.json] [--shots dir] [--port n] [--src folder]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLab, sourceFlag } from './build.mjs';
import { printReport } from './report.mjs';
import { sceneQuery, sceneSize } from './scene.mjs';
import { startServer } from './serve.mjs';
import { scenesOf } from './sets.mjs';
import { locateStage, readPng, recoverSigma } from './sigma.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Measures `scenes` in Safari on the simulator `udid`. `deviceWidth` and
 * `deviceHeight` are the part of its screen a page can use, in CSS px: a
 * larger stage gets a wider layout viewport, which Safari scales down to fit.
 */
export async function measureSafari(
  udid,
  scenes,
  {
    port = 8834,
    shots,
    name = 'scenes',
    src,
    count,
    deviceWidth = 420,
    deviceHeight = 700,
  } = {}
) {
  const dir =
    shots ?? fs.mkdtempSync(path.join(os.tmpdir(), 'progressive-shots-'));
  fs.mkdirSync(dir, { recursive: true });
  const state = { query: '' };
  const server = await startServer(await buildLab(src), port, state);
  const simctl = (...args) =>
    execFileSync('xcrun', ['simctl', ...args], { stdio: 'pipe' });
  // The page is opened bare and finds its scene by polling: openurl does not
  // carry a long query through.
  const open = () =>
    simctl(
      'openurl',
      udid,
      `http://localhost:${port}/lab.html?mode=none&poll=1`
    );
  const results = [];
  try {
    let opened = false;
    for (const scene of scenes) {
      const { stageWidth, stageHeight } = sceneSize(scene);
      const needed = Math.ceil(
        Math.max(stageWidth, (stageHeight * deviceWidth) / deviceHeight)
      );
      const fitted = { ...scene, vw: needed > deviceWidth ? needed : 0 };
      state.query = `${sceneQuery(fitted)}&poll=1`;
      if (!opened) {
        open();
        opened = true;
      }
      const file = path.join(dir, `safari-${name}-${scene.id}.png`);
      let located;
      let image;
      for (let attempt = 0; attempt < 40; attempt++) {
        await sleep(attempt === 0 ? 900 : 400);
        simctl('io', udid, 'screenshot', '--type=png', file);
        image = readPng(file);
        located = locateStage(image, fitted);
        if (located?.id === scene.id) break;
        located = undefined;
        // Another script may have moved Safari away: open the page again.
        if (attempt % 10 === 9) open();
      }
      if (!located)
        throw new Error(
          `scene ${scene.id} never showed in Safari, see ${file}`
        );
      // One more screenshot once the scene is up, so the blur has settled.
      await sleep(500);
      simctl('io', udid, 'screenshot', '--type=png', file);
      image = readPng(file);
      located = locateStage(image, fitted);
      if (located?.id !== scene.id)
        throw new Error(`scene ${scene.id} left the screen, see ${file}`);
      results.push({
        scene,
        scale: located.scale,
        found: located.engine,
        rows: recoverSigma(image, fitted, { located, count }),
      });
    }
  } finally {
    server.close();
  }
  const version = execFileSync(
    'xcrun',
    ['simctl', 'list', 'devices', 'booted'],
    { encoding: 'utf8' }
  )
    .split('\n')
    .filter((line) => line.startsWith('--') || line.includes(udid))
    .slice(-2)
    .map((line) =>
      line
        .replace(/[-()]|Booted/g, ' ')
        .replace(udid, '')
        .trim()
    )
    .join(', ');
  return {
    engine: 'safari',
    version,
    headed: true,
    found: results[0]?.found,
    set: name,
    results,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [udid, set] = process.argv.slice(2);
  const flag = (name) => {
    const at = process.argv.indexOf(name);
    return at < 0 ? undefined : process.argv[at + 1];
  };
  const run = await measureSafari(udid, scenesOf(set), {
    port: Number(flag('--port') ?? 8834),
    shots: flag('--shots'),
    name: set,
    src: sourceFlag(),
  });
  const out = flag('--out');
  if (out) fs.writeFileSync(out, JSON.stringify(run));
  printReport(run);
}
