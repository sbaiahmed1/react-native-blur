// Prints what a run measured against what each scene should draw.
// Usage: node report.mjs <run.json> [more.json]
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { iosSigma } from './ios-curve.mjs';

const fixed = (value, digits = 1) => value.toFixed(digits).padStart(digits + 5);

/** The sigma a scene should draw at `position`, or undefined when nothing says. */
export function expectedSigma(scene, position) {
  if (scene.mode === 'progressive') return iosSigma(scene, position);
  if (scene.mode === 'plain' && !scene.mask) return scene.sigma;
  if (scene.mode === 'stack' && scene.layers.every((layer) => !layer.m)) {
    return Math.hypot(...scene.layers.map((layer) => layer.r));
  }
  return undefined;
}

export function sceneLabel(scene) {
  if (scene.mode === 'progressive') {
    const direction = scene.direction
      .replace('blurred', '')
      .replace(/Clear.*|ToClear.*/, '');
    const offset = scene.offset ? ` offset ${scene.offset}` : '';
    const along =
      scene.along && scene.along !== 400 ? ` along ${scene.along}` : '';
    return `amount ${scene.amount} ${scene.curve} ${direction}${offset}${along}`;
  }
  if (scene.mode === 'plain')
    return `blur(${scene.sigma}px)${scene.mask ? ` mask ${scene.mask.match(/[\d.]+\)/)?.[0].slice(0, -1)}` : ''}`;
  if (scene.mode === 'stack')
    return `stack ${scene.layers.map((layer) => layer.r).join(' + ')}`;
  return scene.mode;
}

/** The worst and the mean gap between the measured and the expected sigma of one scene. */
export function compare(result) {
  let worst = 0;
  let worstAt = 0;
  let sum = 0;
  let count = 0;
  let rms = 0;
  for (const row of result.rows) {
    const expected = expectedSigma(result.scene, row.position);
    if (expected === undefined) continue;
    const gap = row.sigma - expected;
    sum += Math.abs(gap);
    count++;
    rms = Math.max(rms, row.rms);
    if (Math.abs(gap) > Math.abs(worst)) {
      worst = gap;
      worstAt = row.position;
    }
  }
  return { worst, worstAt, mean: count ? sum / count : 0, rms };
}

export function printReport(run, { detail = false } = {}) {
  console.log(
    `\n== ${run.engine} ${run.version ?? ''}${run.headed ? ' in a window' : ''}, set ${run.set}` +
      `${run.found ? `, the library found ${run.found}` : ''}`
  );
  for (const result of run.results) {
    const { scene, rows } = result;
    const label = sceneLabel(scene).padEnd(44);
    if (
      expectedSigma(scene, 0.5) === undefined ||
      scene.mode !== 'progressive'
    ) {
      const sigmas = rows.map((row) => row.sigma).sort((a, b) => a - b);
      const mid = sigmas[sigmas.length >> 1];
      const expected = expectedSigma(scene, 0.5);
      console.log(
        `${label} sigma ${fixed(mid, 2)}  (${fixed(sigmas[0], 2)} to ${fixed(sigmas.at(-1), 2)})` +
          `${expected === undefined ? '' : `  expected ${fixed(expected, 2)}`}  misfit ${fixed(100 * Math.max(...rows.map((row) => row.rms)), 2)}%`
      );
      continue;
    }
    const { worst, worstAt, mean, rms } = compare(result);
    console.log(
      `${label} worst ${fixed(worst)} px at ${fixed(100 * worstAt, 0)}%  mean ${fixed(mean)} px  misfit up to ${fixed(100 * rms, 1)}%`
    );
    if (detail) {
      const step = Math.max(1, Math.floor(rows.length / 20));
      for (let k = 0; k < rows.length; k += step) {
        const row = rows[k];
        const expected = expectedSigma(scene, row.position);
        console.log(
          `    ${fixed(100 * row.position, 1)}%  iOS ${fixed(expected, 2)}  web ${fixed(row.sigma, 2)}  gap ${fixed(row.sigma - expected, 2)}  misfit ${fixed(100 * row.rms, 1)}%`
        );
      }
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const detail = process.argv.includes('--detail');
  for (const file of process.argv
    .slice(2)
    .filter((arg) => !arg.startsWith('--'))) {
    printReport(JSON.parse(fs.readFileSync(file, 'utf8')), { detail });
  }
}
