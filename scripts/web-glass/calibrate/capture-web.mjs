// Captures calibration scenes as the web glass draws them in a browser that
// Playwright drives, cropped to the same 1170x1800 px as the iOS captures.
//
//   node calibrate/capture-web.mjs --engine chromium|firefox|webkit --out <dir>
//     [--src <checkout>]       the library sources to draw with, default this checkout
//     [--scenes <file.json>]   scenes to capture, default the dev list
//     [--only <ids>]           ids separated by commas, * matches any text
//     [--look <json|@file>]    values laid over GLASS_LOOKS, e.g. '{"clear":{"light":{"optics":{"depth":40}}}}'
//     [--draw before]          glass as 7.0.0 drew it, the baseline
//     [--channel <name>]       chromium only: chrome (default), msedge, or bundled
//     [--headed]               open a window
//     [--port <n>]             port of the page's server, default any free one
//
// A fitter can import openWebCapture() and call capture() in a loop instead.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { backdropCheck, isBlank, settle } from './util/frame.mjs';
import { decodePng, writePng } from './util/png.mjs';
import { FRAME_HEIGHT, FRAME_WIDTH, backdropBytes, loadScenes, parseArgs, sceneCode, selectScenes } from './util/scenes.mjs';
import { buildPage, drawsBackdropFilter, pageUrl, readLook, servePage } from './util/web.mjs';

const ENGINES = { chromium, firefox, webkit };

/**
 * Opens a browser on the calibration page built from `src`.
 *
 * Returns { info, capture, close }. `capture(scene, { look, draw })` resolves
 * to { image, shots, ms, backdrop, drawsBackdropFilter, route }, where `image`
 * is the scene's 1170x1800 px as { width, height, data }. A `look` other than
 * the last one reloads the page, so no cache of the library outlives it.
 */
export async function openWebCapture({ engine = 'chromium', src, channel = 'chrome', headed = false, port = 0 } = {}) {
  const type = ENGINES[engine];
  if (!type) throw new Error(`--engine is one of ${Object.keys(ENGINES).join(', ')}`);
  const built = await buildPage({ src });
  const server = await servePage({ dir: built.dir, port });
  const options = { headless: !headed };
  if (engine === 'chromium') {
    if (channel && channel !== 'bundled') options.channel = channel;
    // The screenshot holds what the display would show. Without this that is
    // the Mac's display profile, not sRGB.
    options.args = ['--force-color-profile=srgb'];
  }
  if (engine === 'firefox') {
    // Firefox cannot write to ~/Library from a sandbox, so give it a home.
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rnblur-firefox-'));
    fs.mkdirSync(path.join(home, 'Library'), { recursive: true });
    options.env = { ...process.env, HOME: home, CFFIXED_USER_HOME: home };
  }
  const browser = await type.launch(options);
  const context = await browser.newContext({
    // Wide and tall enough for the frame, its code strip and the probe under it.
    viewport: { width: FRAME_WIDTH + 10, height: FRAME_HEIGHT + 40 },
    deviceScaleFactor: 3,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  let loaded = null;
  let turn = 0;

  const info = {
    kind: 'web',
    engine,
    channel: engine === 'chromium' ? channel : null,
    browserVersion: browser.version(),
    headed,
    src: built.src,
    srcCommit: built.commit,
    srcDirty: built.dirty,
    userAgent: null,
  };

  async function capture(scene, { look = null, draw = 'lens', timeoutMs = 20000 } = {}) {
    const key = JSON.stringify(look);
    if (loaded !== key) {
      await page.goto(pageUrl(server.url, { look }));
      loaded = key;
    }
    await page.emulateMedia({ colorScheme: scene.scheme });
    const code = sceneCode(turn++, scene.id);
    const state = await page.evaluate(
      ([spec, number, mode]) => {
        const calibrate = window.__calibrate;
        calibrate.show(spec, number, mode);
        return { problem: calibrate.problem, route: calibrate.route, userAgent: calibrate.userAgent, scheme: calibrate.scheme(), look: calibrate.look };
      },
      [scene, code, draw]
    );
    if (state.problem) throw new Error(state.problem);
    if (state.scheme !== scene.scheme) throw new Error(`the page is in the ${state.scheme} scheme, the scene wants ${scene.scheme}`);
    info.userAgent = state.userAgent;
    await page.waitForFunction(() => window.__calibrate.ready || window.__calibrate.failed, null, { timeout: timeoutMs });
    if (await page.evaluate(() => window.__calibrate.failed)) throw new Error('the backdrop image did not load');
    const result = await settle({
      code,
      timeoutMs,
      intervalMs: 120,
      shoot: async () => decodePng(await page.screenshot({ type: 'png' })),
      hideMarkers: () => page.evaluate(() => window.__calibrate.setMarkers(false)),
    });
    if (errors.length > 0) throw new Error(`the page threw: ${errors.splice(0).join('; ')}`);
    if (isBlank(result.scene)) throw Object.assign(new Error('the scene is blank'), { shot: result.scene });
    const backdrop = backdropCheck(result.scene, decodePng(await backdropBytes(scene)), scene);
    if (backdrop.problem) throw new Error(backdrop.problem);
    return {
      image: result.scene,
      shots: result.shots,
      ms: result.ms,
      code,
      backdrop,
      drawsBackdropFilter: drawsBackdropFilter(result.located, result.frame),
      // 'before' never goes through the library's glass, whatever the route.
      route: draw === 'before' ? 'before' : state.route,
    };
  }

  async function close() {
    await browser.close();
    await server.close();
    fs.rmSync(built.dir, { recursive: true, force: true });
  }

  return { info, capture, close };
}

async function main() {
  const args = parseArgs(process.argv.slice(2), ['headed']);
  if (!args.engine || !args.out) {
    console.error(
      'Usage: node calibrate/capture-web.mjs --engine chromium|firefox|webkit --out <dir> [--src <checkout>] [--scenes <file.json>] [--only <ids>] [--look <json|@file>] [--draw before] [--channel <name>] [--headed] [--port <n>]'
    );
    process.exit(2);
  }
  const outDir = path.resolve(args.out);
  fs.mkdirSync(outDir, { recursive: true });
  const scenes = selectScenes(loadScenes(args.scenes), args.only);
  const look = readLook(args.look);
  const draw = args.draw === 'before' ? 'before' : 'lens';
  const session = await openWebCapture({
    engine: args.engine,
    src: args.src,
    channel: args.channel,
    headed: Boolean(args.headed),
    port: args.port ? Number(args.port) : 0,
  });
  const manifest = { ...session.info, drawnBy: null, capturedAt: new Date().toISOString(), look, draw, routes: [], drawsBackdropFilter: null, scenes: {} };
  const failed = [];
  try {
    for (const scene of scenes) {
      try {
        const result = await session.capture(scene, { look, draw });
        if (result.backdrop.pixels > result.image.width * result.image.height * 0.01 && result.backdrop.share > 0.02) {
          throw Object.assign(new Error(`${(result.backdrop.share * 100).toFixed(1)}% of the pixels away from the effects are not the backdrop's`), { shot: result.image });
        }
        writePng(path.join(outDir, `${scene.id}.png`), result.image);
        fs.writeFileSync(path.join(outDir, `${scene.id}.json`), JSON.stringify(scene, null, 2) + '\n');
        manifest.scenes[scene.id] = { code: result.code, shots: result.shots, ms: result.ms, route: result.route, backdrop: result.backdrop };
        if (!manifest.routes.includes(result.route)) manifest.routes.push(result.route);
        if (result.drawsBackdropFilter !== null) manifest.drawsBackdropFilter = result.drawsBackdropFilter;
        console.log(`${scene.id}  ${result.ms} ms, route ${result.route}, backdrop differs in ${(result.backdrop.share * 100).toFixed(3)}% (max ${result.backdrop.max})`);
      } catch (error) {
        failed.push(scene.id);
        console.error(`${scene.id}  FAILED: ${error.message}`);
        if (error.shot) writePng(path.join(outDir, 'failed', `${scene.id}.png`), error.shot);
      }
    }
  } finally {
    await session.close();
  }
  manifest.userAgent = session.info.userAgent;
  manifest.drawnBy = `web, ${args.engine} ${session.info.browserVersion}${session.info.headed ? '' : ' headless'}, ${draw === 'before' ? 'the 7.0.0 blur' : `route ${manifest.routes.join('/')}`}`;
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`${scenes.length - failed.length} of ${scenes.length} scenes in ${outDir}`);
  console.log(`${manifest.drawnBy}; backdrop-filter ${manifest.drawsBackdropFilter === null ? 'not probed' : manifest.drawsBackdropFilter ? 'draws' : 'DOES NOT DRAW'} in this browser`);
  if (manifest.drawsBackdropFilter === false) {
    console.error("These pictures hold no backdrop-filter, so no blur and no lens that relies on it. Playwright's screenshots of Firefox and WebKit never do, with or without --headed.");
  }
  if (failed.length > 0) {
    console.error(`Failed: ${failed.join(', ')}`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
