// Captures calibration scenes as native iOS draws them: builds the example app
// for the simulator in Release (the JS bundle is inside the app, so no Metro
// and no dev overlay), installs it, opens each scene by URL and saves the
// scene cropped to 1170x1800 px.
//
//   node calibrate/capture-ios.mjs --udid <simulator udid> --out <dir>
//     [--scenes <file.json>]   scenes to capture, default the dev list
//     [--only <ids>]           ids separated by commas, * matches any text
//     [--skip-build]           use the Release app that is already built
//     [--skip-install]         use the app that is already on the simulator
//
// Every scene goes to the app as `exampleapp://calibrate?spec=<base64url>`,
// so scenes that are not in the app's own list need no new build.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { backdropCheck, isBlank, settle } from './util/frame.mjs';
import { decodePng, displayP3ToSrgb, isDisplayP3, pngColorInfo, writePng } from './util/png.mjs';
import { REPO, backdropBytes, encodeSpec, loadScenes, parseArgs, sceneCode, selectScenes, sleep } from './util/scenes.mjs';

const run = promisify(execFile);
const BUNDLE_ID = 'com.sbaiahmed1.reactnativeblurexampleapp';
const EXAMPLE = path.join(REPO, 'example');

const BUILD = [
  '-workspace', 'ios/BlurExample.xcworkspace',
  '-scheme', 'BlurExample',
  '-configuration', 'Release',
  '-sdk', 'iphonesimulator',
  '-destination', 'generic/platform=iOS Simulator',
  `ARCHS=${process.arch === 'arm64' ? 'arm64' : 'x86_64'}`,
  'ONLY_ACTIVE_ARCH=NO',
  'COMPILER_INDEX_STORE_ENABLE=NO',
  'DEBUG_INFORMATION_FORMAT=dwarf',
  'CC=clang', 'CPLUSPLUS=clang++', 'LD=clang', 'LDPLUSPLUS=clang++',
];

const args = parseArgs(process.argv.slice(2), ['skip-build', 'skip-install']);
if (!args.udid || !args.out) {
  console.error('Usage: node calibrate/capture-ios.mjs --udid <simulator udid> --out <dir> [--scenes <file.json>] [--only <ids>] [--skip-build] [--skip-install]');
  process.exit(2);
}
const udid = args.udid;
const outDir = path.resolve(args.out);
fs.mkdirSync(outDir, { recursive: true });
const simctl = (...rest) => run('xcrun', ['simctl', ...rest]);

async function device() {
  const { stdout } = await simctl('list', 'devices', '-j');
  for (const [runtime, devices] of Object.entries(JSON.parse(stdout).devices)) {
    const found = devices.find((item) => item.udid === udid);
    if (found) {
      const version = runtime.replace(/^.*SimRuntime\./, '').replace(/-/g, '.').replace(/^(\w+)\./, '$1 ');
      return { name: found.name, state: found.state, runtime: version };
    }
  }
  throw new Error(`No simulator has the udid ${udid}`);
}

function build() {
  const log = path.join(outDir, 'xcodebuild.log');
  console.log(`Building the example app in Release (log: ${log})`);
  return new Promise((resolve, reject) => {
    const child = spawn('xcodebuild', [...BUILD, 'build'], { cwd: EXAMPLE, stdio: ['ignore', fs.openSync(log, 'w'), 'inherit'] });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) return resolve();
      const errors = fs.readFileSync(log, 'utf8').split('\n').filter((line) => /error[: ]|BUILD FAILED/.test(line));
      reject(new Error(`xcodebuild failed with ${code}:\n${errors.slice(-30).join('\n')}`));
    });
  });
}

async function appPath() {
  const { stdout } = await run('xcodebuild', [...BUILD, '-showBuildSettings', '-json'], { cwd: EXAMPLE, maxBuffer: 64 << 20 });
  const settings = JSON.parse(stdout).find((item) => item.target === 'BlurExample').buildSettings;
  const app = path.join(settings.TARGET_BUILD_DIR, settings.WRAPPER_NAME);
  if (!fs.existsSync(path.join(app, 'main.jsbundle'))) throw new Error(`${app} holds no main.jsbundle: build it without --skip-build`);
  return app;
}

async function git(...rest) {
  try {
    return (await run('git', rest, { cwd: REPO })).stdout.trim();
  } catch {
    return null;
  }
}

const shotFile = path.join(outDir, '.shot.png');
let colour = 'sRGB';
async function shoot() {
  await simctl('io', udid, 'screenshot', '--type=png', shotFile);
  const bytes = fs.readFileSync(shotFile);
  const image = decodePng(bytes);
  // A wide-gamut screenshot holds Display P3 samples. The web captures are
  // sRGB, so bring it there before anything reads a colour from it.
  if (isDisplayP3(pngColorInfo(bytes))) {
    displayP3ToSrgb(image);
    colour = 'Display P3, converted to sRGB';
  }
  return image;
}

const target = await device();
if (target.state !== 'Booted') throw new Error(`${target.name} (${udid}) is not booted. Boot it first.`);
const scenes = selectScenes(loadScenes(args.scenes), args.only);
const reference = `${target.runtime} simulator`;
console.log(`${scenes.length} scenes on ${target.name}, ${reference}`);

if (!args['skip-build']) await build();
let app = null;
if (!args['skip-install']) {
  app = await appPath();
  await simctl('install', udid, app);
  console.log(`Installed ${app}`);
}

// Start from a fresh app in front. Opening the URL from behind another app
// makes iOS ask "Open in Blur Example?" first.
await simctl('terminate', udid, BUNDLE_ID).catch(() => {});
await simctl('launch', udid, BUNDLE_ID);
await sleep(1500);

const manifestFile = path.join(outDir, 'manifest.json');
const previous = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : {};
const manifest = {
  kind: 'ios-native',
  drawnBy: `native iOS, ${reference}`,
  device: target.name,
  udid,
  runtime: target.runtime,
  capturedAt: new Date().toISOString(),
  repo: { commit: await git('rev-parse', 'HEAD'), branch: await git('rev-parse', '--abbrev-ref', 'HEAD') },
  app: app ? { path: app, bundleBuiltAt: fs.statSync(path.join(app, 'main.jsbundle')).mtime.toISOString() } : (previous.app ?? null),
  screenshotColour: colour,
  scenes: previous.kind === 'ios-native' ? (previous.scenes ?? {}) : {},
};

const failed = [];
let scheme = null;
for (const [index, scene] of scenes.entries()) {
  const code = sceneCode(index, scene.id);
  try {
    if (scene.scheme !== scheme) {
      await simctl('ui', udid, 'appearance', scene.scheme);
      scheme = scene.scheme;
    }
    const url = `exampleapp://calibrate?spec=${encodeSpec(scene)}&code=${code}`;
    await simctl('openurl', udid, url);
    // The first scene waits for the app to start, which takes a few seconds.
    const result = await settle({
      shoot,
      code,
      timeoutMs: index === 0 ? 40000 : 20000,
      hideMarkers: () => simctl('openurl', udid, `${url}&markers=0`),
    });
    if (isBlank(result.scene)) throw Object.assign(new Error('the scene is blank'), { shot: result.scene });
    const check = backdropCheck(result.scene, decodePng(await backdropBytes(scene)), scene);
    if (check.problem) throw new Error(check.problem);
    if (check.pixels > result.scene.width * result.scene.height * 0.01 && check.share > 0.02) {
      throw Object.assign(new Error(`${(check.share * 100).toFixed(1)}% of the pixels away from the effects are not the backdrop's`), { shot: result.scene });
    }
    writePng(path.join(outDir, `${scene.id}.png`), result.scene);
    fs.writeFileSync(path.join(outDir, `${scene.id}.json`), JSON.stringify(scene, null, 2) + '\n');
    manifest.scenes[scene.id] = { code, shots: result.shots, ms: result.ms, backdrop: check };
    console.log(`${scene.id}  ${result.ms} ms, ${result.shots} shots, backdrop differs in ${(check.share * 100).toFixed(3)}% (max ${check.max})`);
  } catch (error) {
    failed.push(scene.id);
    console.error(`${scene.id}  FAILED: ${error.message}`);
    if (error.shot) writePng(path.join(outDir, 'failed', `${scene.id}.png`), error.shot);
  }
}
manifest.screenshotColour = colour;
fs.rmSync(shotFile, { force: true });
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
console.log(`${scenes.length - failed.length} of ${scenes.length} scenes in ${outDir}`);
if (failed.length > 0) {
  console.error(`Failed: ${failed.join(', ')} (what was on screen is in ${path.join(outDir, 'failed')})`);
  process.exit(1);
}
