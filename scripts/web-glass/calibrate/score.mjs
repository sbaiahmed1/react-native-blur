// Scores one set of captures against another, usually the web glass against
// native iOS: how far apart the two pictures of each scene are, as a number.
//
//   node calibrate/score.mjs --ref <dir> --test <dir>
//     [--out <file.json>]    write the full result as JSON
//     [--heatmaps <dir>]     write <id>.png per scene: reference, test, difference
//     [--only <ids>]         ids separated by commas, * matches any text
//     [--grow <pt>]          how far around an effect its region reaches, default 24
//
// Per scene, and as means over the scenes:
//   glass  the mean CIEDE2000 difference over the effects' regions (every glass
//          view and progressive blur, grown by 24 pt), as a percentage: a
//          difference of 100 is 100%.
//   scene  the same over the whole 390x600 pt scene.
//   For a progressive blur over a backdrop with a black and white edge, the
//   blur's sigma in pt along the fade, in both pictures.
// Scenes marked `kind: "check"` (no effect in them) measure the harness and
// are reported apart.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deltaEMap, heatImage } from './util/color.mjs';
import { progressiveSigma } from './util/edge.mjs';
import { distanceField } from './util/mask.mjs';
import { createImage, readPng, writePng } from './util/png.mjs';
import { SCALE, SCENE_HEIGHT, SCENE_WIDTH, parseArgs, parseSceneSpec, selectScenes } from './util/scenes.mjs';

const round = (value, digits = 3) => (value === null ? null : Number(value.toFixed(digits)));

/** How wide in pt the band just inside an outline is that counts as the rim. */
const RIM = 12;

/** What kind of scene a spec is, for the means per kind. */
export function sceneKind(spec) {
  if (spec.kind === 'check') return 'check';
  if (spec.groups?.length) return 'container';
  if (spec.progressive?.length) return 'progressive';
  return 'glass';
}

/**
 * The difference between two 1170x1800 captures of the scene `spec`.
 * Returns { glass, scene, parts, p95, progressive, map }: percentages, the
 * sigma readings of each progressive view, and the per-pixel difference map.
 */
export function scoreScene(ref, test, spec, { grow = 24 } = {}) {
  const width = SCENE_WIDTH * SCALE;
  const height = SCENE_HEIGHT * SCALE;
  for (const [name, image] of [['reference', ref], ['test', test]]) {
    if (image.width !== width || image.height !== height) {
      throw new Error(`${spec.id}: the ${name} capture is ${image.width}x${image.height} px, not ${width}x${height}`);
    }
  }
  const map = deltaEMap(ref, test);
  const field = distanceField(spec, grow);
  const sums = { scene: 0, glass: 0, inside: 0, rim: 0, outside: 0 };
  const counts = { scene: map.length, glass: 0, inside: 0, rim: 0, outside: 0 };
  const inGlass = [];
  for (let i = 0; i < map.length; i++) {
    const value = map[i];
    sums.scene += value;
    const distance = field[i];
    if (distance === Infinity) continue;
    sums.glass += value;
    counts.glass++;
    inGlass.push(value);
    const part = distance > 0 ? 'outside' : distance >= -RIM ? 'rim' : 'inside';
    sums[part] += value;
    counts[part]++;
  }
  const mean = (key) => (counts[key] > 0 ? round(sums[key] / counts[key]) : null);
  let p95 = null;
  if (inGlass.length > 0) {
    const sorted = Float32Array.from(inGlass).sort();
    p95 = round(sorted[Math.floor(sorted.length * 0.95)]);
  }
  const progressive = (spec.progressive ?? []).map((view, index) => {
    const refSigma = progressiveSigma(ref, spec, view);
    const testSigma = progressiveSigma(test, spec, view);
    if (!refSigma || !testSigma) return { view: index, readable: false };
    // Compare where both pictures show a blur that the fit pins down.
    const ratios = [];
    for (let k = 0; k < refSigma.length; k++) {
      const a = refSigma[k];
      const b = testSigma[k];
      if (a.sigma === null || b.sigma === null || a.truncated || b.truncated) continue;
      if (a.sigma < 0.5 && b.sigma < 0.5) continue;
      ratios.push(Math.log(Math.max(b.sigma, 0.1) / Math.max(a.sigma, 0.1)));
    }
    const peak = (list) => round(Math.max(0, ...list.filter((item) => item.sigma !== null).map((item) => item.sigma)));
    return {
      view: index,
      readable: true,
      direction: view.direction ?? 'blurredTopClearBottom',
      blurAmount: view.blurAmount ?? 20,
      fadeCurve: view.fadeCurve ?? 'easeIn',
      peakSigma: { ref: peak(refSigma), test: peak(testSigma) },
      // 0 when the test blurs as much as the reference at every point; 0.5
      // when it is typically 1.65 times as strong or as weak.
      sigmaError: ratios.length > 0 ? round(ratios.reduce((sum, value) => sum + Math.abs(value), 0) / ratios.length) : null,
      sigmaBias: ratios.length > 0 ? round(ratios.reduce((sum, value) => sum + value, 0) / ratios.length) : null,
      compared: ratios.length,
      ref: refSigma,
      test: testSigma,
    };
  });
  return {
    glass: mean('glass'),
    scene: mean('scene'),
    parts: { inside: mean('inside'), rim: mean('rim'), outside: mean('outside') },
    p95,
    progressive,
    map,
  };
}

/** The reference, the test and their difference side by side. */
function triptych(ref, test, map) {
  const out = createImage(ref.width * 3, ref.height);
  const heat = heatImage(map, ref.width, ref.height);
  [ref, test, heat].forEach((panel, index) => {
    for (let y = 0; y < ref.height; y++) {
      const row = panel.data.subarray(y * ref.width * 4, (y + 1) * ref.width * 4);
      out.data.set(row, (y * out.width + index * ref.width) * 4);
    }
  });
  return out;
}

function readManifest(dir) {
  const file = path.join(dir, 'manifest.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

/**
 * Scores every scene that both folders hold. The scenes' specs come from the
 * reference folder, where a capture script wrote them next to the pictures.
 */
export function scoreFolders({ ref, test, only, grow = 24, heatmaps } = {}) {
  const ids = fs
    .readdirSync(ref)
    .filter((name) => name.endsWith('.png') && fs.existsSync(path.join(ref, name.replace(/\.png$/, '.json'))))
    .map((name) => name.replace(/\.png$/, ''));
  const specs = ids.map((id) => parseSceneSpec(JSON.parse(fs.readFileSync(path.join(ref, `${id}.json`), 'utf8'))));
  const chosen = selectScenes(specs, only);
  const scenes = [];
  const missing = [];
  for (const spec of chosen) {
    const testFile = path.join(test, `${spec.id}.png`);
    if (!fs.existsSync(testFile)) {
      missing.push(spec.id);
      continue;
    }
    const testSpec = path.join(test, `${spec.id}.json`);
    if (fs.existsSync(testSpec) && JSON.stringify(parseSceneSpec(JSON.parse(fs.readFileSync(testSpec, 'utf8')))) !== JSON.stringify(spec)) {
      throw new Error(`${spec.id}: the two folders hold different scenes under this id`);
    }
    const refImage = readPng(path.join(ref, `${spec.id}.png`));
    const testImage = readPng(testFile);
    const { map, ...score } = scoreScene(refImage, testImage, spec, { grow });
    if (heatmaps) writePng(path.join(heatmaps, `${spec.id}.png`), triptych(refImage, testImage, map));
    scenes.push({ id: spec.id, kind: sceneKind(spec), ...score });
  }
  const average = (list, key) => {
    const values = list.map((item) => item[key]).filter((value) => value !== null);
    return values.length > 0 ? round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
  };
  const scored = scenes.filter((item) => item.kind !== 'check');
  const checks = scenes.filter((item) => item.kind === 'check');
  const byKind = {};
  for (const kind of ['glass', 'container', 'progressive']) {
    const list = scored.filter((item) => item.kind === kind);
    if (list.length > 0) byKind[kind] = { scenes: list.length, glass: average(list, 'glass'), scene: average(list, 'scene') };
  }
  const sigma = scored.flatMap((item) => item.progressive.filter((view) => view.readable && view.sigmaError !== null));
  const refManifest = readManifest(ref);
  const testManifest = readManifest(test);
  return {
    ref: { dir: path.resolve(ref), drawnBy: refManifest?.drawnBy ?? null },
    test: {
      dir: path.resolve(test),
      drawnBy: testManifest?.drawnBy ?? null,
      src: testManifest?.src ?? null,
      srcCommit: testManifest?.srcCommit ?? null,
      look: testManifest?.look ?? null,
      draw: testManifest?.draw ?? null,
      drawsBackdropFilter: testManifest?.drawsBackdropFilter ?? null,
    },
    unit: 'mean CIEDE2000 as a percentage (a difference of 100 is 100%)',
    grow,
    mean: { scenes: scored.length, glass: average(scored, 'glass'), scene: average(scored, 'scene') },
    byKind,
    // What the two capture paths differ by when nothing is drawn over the
    // backdrop. Every score above is only as good as this is small.
    noiseFloor: { scenes: checks.length, scene: checks.length > 0 ? round(Math.max(...checks.map((item) => item.scene))) : null },
    progressiveSigma: {
      views: sigma.length,
      error: sigma.length > 0 ? round(sigma.reduce((sum, view) => sum + view.sigmaError, 0) / sigma.length) : null,
    },
    missing,
    scenes,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.ref || !args.test) {
    console.error('Usage: node calibrate/score.mjs --ref <dir> --test <dir> [--out <file.json>] [--heatmaps <dir>] [--only <ids>] [--grow <pt>]');
    process.exit(2);
  }
  const result = scoreFolders({
    ref: args.ref,
    test: args.test,
    only: args.only,
    grow: args.grow ? Number(args.grow) : 24,
    heatmaps: args.heatmaps ? path.resolve(args.heatmaps) : undefined,
  });
  const cell = (value) => (value === null ? '     -' : value.toFixed(2).padStart(6));
  console.log(`reference: ${result.ref.drawnBy ?? result.ref.dir}`);
  console.log(`test:      ${result.test.drawnBy ?? result.test.dir}`);
  console.log('');
  console.log(`${'scene'.padEnd(38)}${' glass%'} ${' scene%'}  inside    rim outside  sigma ref/test (pt)`);
  for (const scene of result.scenes) {
    const sigma = scene.progressive
      .filter((view) => view.readable)
      .map((view) => `${view.peakSigma.ref}/${view.peakSigma.test}${view.sigmaError === null ? '' : ` err ${view.sigmaError}`}`)
      .join(', ');
    console.log(
      `${scene.id.padEnd(38)}${cell(scene.glass)}  ${cell(scene.scene)}  ${cell(scene.parts.inside)} ${cell(scene.parts.rim)}  ${cell(scene.parts.outside)}  ${sigma}${scene.kind === 'check' ? '(check)' : ''}`
    );
  }
  console.log('');
  for (const [kind, value] of Object.entries(result.byKind)) {
    console.log(`${`mean, ${value.scenes} ${kind} scenes`.padEnd(38)}${cell(value.glass)}  ${cell(value.scene)}`);
  }
  console.log(`${`MEAN, ${result.mean.scenes} scenes`.padEnd(38)}${cell(result.mean.glass)}  ${cell(result.mean.scene)}`);
  if (result.progressiveSigma.views > 0) {
    console.log(`progressive blur sigma, mean |ln(test/ref)| over ${result.progressiveSigma.views} views: ${result.progressiveSigma.error}`);
  }
  console.log(
    result.noiseFloor.scenes > 0
      ? `noise floor (worst scene% of ${result.noiseFloor.scenes} scenes with no effect): ${result.noiseFloor.scene}`
      : 'noise floor: not measured, the folders hold no check scene'
  );
  if (result.test.drawsBackdropFilter === false) console.log('WARNING: the test browser drew no backdrop-filter.');
  if (result.missing.length > 0) console.log(`Not in the test folder: ${result.missing.join(', ')}`);
  if (args.out) {
    fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
    fs.writeFileSync(args.out, JSON.stringify(result, null, 2) + '\n');
    console.log(`Wrote ${args.out}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
