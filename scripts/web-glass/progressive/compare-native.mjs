// Draws the views of the native iOS captures on the web, at the same size and
// with the same props, and compares the blur sigma line by line.
// Usage: node compare-native.mjs <chrome|firefox|safari> <captures folder>
//          [--udid <simulator>] [--headed] [--src folder] [--out file.json] [--shots dir]
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sourceFlag } from './build.mjs';
import { readCaptures } from './ios-capture.mjs';
import { iosSigma } from './ios-curve.mjs';
import { measure } from './measure.mjs';
import { measureSafari } from './safari.mjs';
import { DEFAULTS, isHorizontal } from './scene.mjs';

/** The lab scene with the frame and the props of a captured view. */
export function sceneFor(capture, id) {
  const horizontal = isHorizontal(capture.view.direction);
  return {
    ...DEFAULTS,
    ...capture.scene,
    id,
    mode: 'progressive',
    along: horizontal ? capture.view.width : capture.view.height,
    across: horizontal ? capture.view.height : capture.view.width,
  };
}

/**
 * The gaps between the web and the native rows of one capture, over the rows
 * whose edge profile fits inside the view on both: the worst and the mean gap
 * from the capture, and the worst gap of each from the curve read from the
 * Swift source.
 */
export function compareRows(capture, rows) {
  const out = {
    rows: 0,
    worst: 0,
    worstAt: 0,
    mean: 0,
    webFromCurve: 0,
    nativeFromCurve: 0,
  };
  capture.rows.forEach((native, k) => {
    const web = rows[k];
    if (native.clipped || web.clipped) return;
    const curve = iosSigma(capture.scene, native.position);
    const gap = web.sigma - native.sigma;
    out.rows++;
    out.mean += Math.abs(gap);
    if (Math.abs(gap) > Math.abs(out.worst))
      [out.worst, out.worstAt] = [gap, native.position];
    if (Math.abs(web.sigma - curve) > Math.abs(out.webFromCurve))
      out.webFromCurve = web.sigma - curve;
    if (Math.abs(native.sigma - curve) > Math.abs(out.nativeFromCurve))
      out.nativeFromCurve = native.sigma - curve;
  });
  out.mean /= Math.max(1, out.rows);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [engine, folder] = process.argv.slice(2);
  const flag = (name) => {
    const at = process.argv.indexOf(name);
    return at < 0 ? undefined : process.argv[at + 1];
  };
  const captures = readCaptures(folder);
  const scenes = captures.map((capture, index) => sceneFor(capture, index + 1));
  const options = { shots: flag('--shots'), name: 'native', src: sourceFlag() };
  // The native rows are 61 to a view, so the web rows are too.
  const run =
    engine === 'safari'
      ? await measureSafari(flag('--udid'), scenes, { ...options, count: 61 })
      : await measure(engine, scenes, {
          ...options,
          count: 61,
          headed: process.argv.includes('--headed'),
        });
  const fixed = (value, digits = 1) =>
    value.toFixed(digits).padStart(digits + 5);
  console.log(
    `\n== ${run.engine} ${run.version} against the native captures in ${folder}`
  );
  const summary = [];
  captures.forEach((capture, index) => {
    const gaps = compareRows(capture, run.results[index].rows);
    summary.push({ id: capture.id, ...gaps });
    console.log(
      `${capture.id.padEnd(34)} ${String(gaps.rows).padStart(2)} rows  web - native worst ${fixed(gaps.worst)} px at ${fixed(100 * gaps.worstAt, 0)}%` +
        `  mean ${fixed(gaps.mean)} px   from the source curve: web ${fixed(gaps.webFromCurve)}  native ${fixed(gaps.nativeFromCurve)}`
    );
  });
  const out = flag('--out');
  if (out) fs.writeFileSync(out, JSON.stringify({ ...run, summary }));
}
