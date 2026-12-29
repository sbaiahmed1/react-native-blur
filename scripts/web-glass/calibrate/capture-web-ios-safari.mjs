// Captures calibration scenes as the web glass draws them in Safari on an iOS
// simulator: the only real Safari within reach (Playwright's WebKit is not
// Safari and draws no backdrop-filter without a window). The page is opened
// once and then takes its scenes from this script's server, since nothing can
// script Safari there; the pictures are simulator screenshots, cropped by the
// magenta frame like every other capture.
//
//   node calibrate/capture-web-ios-safari.mjs --udid <simulator udid> --out <dir>
//     [--src <checkout>]       the library sources to draw with, default this checkout
//     [--scenes <file.json>]   scenes to capture, default the dev list
//     [--only <ids>]           ids separated by commas, * matches any text
//     [--look <json|@file>]    values laid over GLASS_LOOKS
//     [--draw before]          glass as 7.0.0 drew it, the baseline
//     [--port <n>]             port of the page's server, default any free one
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { backdropCheck, isBlank, settle } from './util/frame.mjs';
import { decodePng, displayP3ToSrgb, isDisplayP3, pngColorInfo, writePng } from './util/png.mjs';
import { backdropBytes, loadScenes, parseArgs, sceneCode, selectScenes, sleep } from './util/scenes.mjs';
import { buildPage, drawsBackdropFilter, pageUrl, readLook, servePage } from './util/web.mjs';

const run = promisify(execFile);
const args = parseArgs(process.argv.slice(2));
if (!args.udid || !args.out) {
  console.error('Usage: node calibrate/capture-web-ios-safari.mjs --udid <simulator udid> --out <dir> [--src <checkout>] [--scenes <file.json>] [--only <ids>] [--look <json|@file>] [--draw before] [--port <n>]');
  process.exit(2);
}
const udid = args.udid;
const outDir = path.resolve(args.out);
fs.mkdirSync(outDir, { recursive: true });
const simctl = (...rest) => run('xcrun', ['simctl', ...rest]);
const scenes = selectScenes(loadScenes(args.scenes), args.only);
const look = readLook(args.look);
const draw = args.draw === 'before' ? 'before' : 'lens';

const { stdout } = await simctl('list', 'devices', '-j');
let target = null;
for (const [runtime, devices] of Object.entries(JSON.parse(stdout).devices)) {
  const found = devices.find((item) => item.udid === udid);
  if (found) target = { name: found.name, state: found.state, runtime: runtime.replace(/^.*SimRuntime\./, '').replace(/-/g, '.').replace(/^(\w+)\./, '$1 ') };
}
if (!target) throw new Error(`No simulator has the udid ${udid}`);
if (target.state !== 'Booted') throw new Error(`${target.name} (${udid}) is not booted. Boot it first.`);

const built = await buildPage({ src: args.src });
const server = await servePage({ dir: built.dir, port: args.port ? Number(args.port) : 0 });

const shotFile = path.join(outDir, '.shot.png');
let shot = null;
async function shoot() {
  await simctl('io', udid, 'screenshot', '--type=png', shotFile);
  const bytes = fs.readFileSync(shotFile);
  shot = decodePng(bytes);
  if (isDisplayP3(pngColorInfo(bytes))) displayP3ToSrgb(shot);
  return shot;
}

/** Waits until the page has told the server about the scene with `code`. */
async function pageReport(code, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const report = server.remote.report();
    if (report && report.code === code && (report.ready || report.failed || report.problem)) return report;
    await sleep(100);
  }
  throw new Error(`Safari did not show the scene within ${timeoutMs} ms. Is the page open? Its last word: ${JSON.stringify(server.remote.report())}`);
}

const manifest = {
  kind: 'web-ios-safari',
  drawnBy: null,
  engine: 'safari',
  device: target.name,
  udid,
  runtime: target.runtime,
  capturedAt: new Date().toISOString(),
  src: built.src,
  srcCommit: built.commit,
  srcDirty: built.dirty,
  look,
  draw,
  userAgent: null,
  routes: [],
  drawsBackdropFilter: null,
  scenes: {},
};
const failed = [];
let scheme = null;
try {
  for (const [index, scene] of scenes.entries()) {
    const code = sceneCode(index, scene.id);
    try {
      if (scene.scheme !== scheme) {
        await simctl('ui', udid, 'appearance', scene.scheme);
        scheme = scene.scheme;
      }
      server.remote.show(scene, code, draw);
      // Safari opens the page once. After that the page asks for its scenes.
      if (index === 0) await simctl('openurl', udid, pageUrl(server.url, { look, draw, remote: server.remote.session }));
      const report = await pageReport(code, index === 0 ? 40000 : 20000);
      if (report.problem) throw new Error(report.problem);
      if (report.failed) throw new Error('the backdrop image did not load');
      if (report.scheme !== scene.scheme) {
        // The appearance reaches the page a moment after simctl returns.
        await sleep(1500);
        const again = server.remote.report();
        if (again?.scheme !== scene.scheme) throw new Error(`the page is in the ${again?.scheme} scheme, the scene wants ${scene.scheme}`);
      }
      const result = await settle({ shoot, code, hideMarkers: async () => server.remote.hideMarkers() });
      if (isBlank(result.scene)) throw Object.assign(new Error('the scene is blank'), { shot: result.scene });
      const check = backdropCheck(result.scene, decodePng(await backdropBytes(scene)), scene);
      if (check.problem) throw new Error(check.problem);
      if (check.pixels > result.scene.width * result.scene.height * 0.01 && check.share > 0.02) {
        throw Object.assign(new Error(`${(check.share * 100).toFixed(1)}% of the pixels away from the effects are not the backdrop's`), { shot: result.scene });
      }
      const route = draw === 'before' ? 'before' : report.route;
      writePng(path.join(outDir, `${scene.id}.png`), result.scene);
      fs.writeFileSync(path.join(outDir, `${scene.id}.json`), JSON.stringify(scene, null, 2) + '\n');
      manifest.scenes[scene.id] = { code, shots: result.shots, ms: result.ms, route, backdrop: check };
      manifest.userAgent = report.userAgent;
      if (!manifest.routes.includes(route)) manifest.routes.push(route);
      const draws = drawsBackdropFilter(result.located, result.frame);
      if (draws !== null) manifest.drawsBackdropFilter = draws;
      console.log(`${scene.id}  ${result.ms} ms, route ${route}, backdrop differs in ${(check.share * 100).toFixed(3)}% (max ${check.max})`);
    } catch (error) {
      failed.push(scene.id);
      console.error(`${scene.id}  FAILED: ${error.message}`);
      const picture = error.shot ?? shot;
      if (picture) writePng(path.join(outDir, 'failed', `${scene.id}.png`), picture);
    }
  }
} finally {
  await server.close();
  fs.rmSync(built.dir, { recursive: true, force: true });
  fs.rmSync(shotFile, { force: true });
}
manifest.drawnBy = `web, Safari on ${target.name} (${target.runtime} simulator), ${draw === 'before' ? 'the 7.0.0 blur' : `route ${manifest.routes.join('/')}`}`;
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`${scenes.length - failed.length} of ${scenes.length} scenes in ${outDir}`);
console.log(`${manifest.drawnBy}; backdrop-filter ${manifest.drawsBackdropFilter === null ? 'not probed' : manifest.drawsBackdropFilter ? 'draws' : 'DOES NOT DRAW'} in this browser`);
if (failed.length > 0) {
  console.error(`Failed: ${failed.join(', ')} (what was on screen is in ${path.join(outDir, 'failed')})`);
  process.exit(1);
}
