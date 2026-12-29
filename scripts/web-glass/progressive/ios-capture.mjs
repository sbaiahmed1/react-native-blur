// Recovers the blur sigma along the ProgressiveBlurView of a native iOS
// capture and compares it with the curve read from the Swift source
// (ios-curve.mjs). A capture is a PNG beside a JSON that names the view's
// frame in pt and its props, over the "edges" backdrop: four quadrants that
// meet in the middle of the screen.
// Usage: node ios-capture.mjs <folder> [--detail] [--out file.json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIGMA_PER_AMOUNT, iosMaskAlpha, iosSigma } from './ios-curve.mjs';
import { isHorizontal } from './scene.mjs';
import { fitEdge, fitWideEdge, readPng } from './sigma.mjs';

/** The sigma in pt at `count` lines along the fade of one captured view. */
export function recoverCapture(
  image,
  view,
  { count = 61, pointWidth = 390 } = {}
) {
  const scale = image.width / pointWidth;
  const horizontal = isHorizontal(view.direction);
  // The quadrants meet at the middle of the screen.
  const edge = horizontal ? image.height / scale / 2 : pointWidth / 2;
  const alongStart = horizontal ? view.x : view.y;
  const alongLength = horizontal ? view.width : view.height;
  const acrossStart = horizontal ? view.y : view.x;
  const acrossLength = horizontal ? view.height : view.width;
  // The fit stays inside the view, and 2 pt off its border.
  const maxHalf =
    Math.min(edge - acrossStart, acrossStart + acrossLength - edge) - 2;
  const rows = [];
  for (let k = 0; k < count; k++) {
    const position = (k + 0.5) / count;
    const centre = (alongStart + position * alongLength) * scale;
    const xs = [];
    const vs = [];
    for (
      let c = Math.ceil((edge - maxHalf) * scale);
      c < (edge + maxHalf) * scale;
      c++
    ) {
      let sum = 0;
      let n = 0;
      for (
        let a = Math.round(centre - scale / 2);
        a < Math.round(centre + scale / 2);
        a++
      ) {
        const i = horizontal
          ? (c * image.width + a) * 4
          : (a * image.width + c) * 4;
        sum += image.data[i] + image.data[i + 1] + image.data[i + 2];
        n += 3;
      }
      xs.push((c + 0.5) / scale - edge);
      vs.push(sum / n);
    }
    const row = { position, ...fitEdge(xs, vs, maxHalf) };
    // A row wider than the view is read again with its two levels held: the
    // light side is white, and the dark side is the tint over black, which
    // fades with the same mask as the blur.
    if (row.clipped && view.tintOverBlack !== undefined) {
      const lo = view.tintOverBlack * view.maskAt(position);
      row.wide = fitWideEdge(xs, vs, maxHalf + 2, lo, 255);
    }
    rows.push(row);
  }
  return rows;
}

/** The level of the 'regular' material tint of a light scheme (#FFFFFF4D) over black. */
const LIGHT_TINT_OVER_BLACK = 77;

/** Every capture of `folder` with one progressive view over the edges backdrop. */
export function readCaptures(folder) {
  const captures = [];
  for (const name of fs.readdirSync(folder).sort()) {
    if (!name.endsWith('.json')) continue;
    const meta = JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8'));
    if (meta.backdrop !== 'edges' || meta.progressive?.length !== 1) continue;
    const view = meta.progressive[0];
    const scene = {
      amount: view.blurAmount,
      direction: view.direction,
      offset: view.startOffset ?? 0,
      curve: view.fadeCurve ?? 'easeIn',
    };
    const image = readPng(path.join(folder, name.replace(/\.json$/, '.png')));
    const rows = recoverCapture(image, {
      ...view,
      // The dark side of the edge is known only for the light tint.
      tintOverBlack:
        meta.scheme === 'light' ? LIGHT_TINT_OVER_BLACK : undefined,
      maskAt: (position) =>
        iosMaskAlpha(scene.direction, scene.offset, scene.curve, position),
    });
    captures.push({ id: meta.id, view, scene, rows });
  }
  return captures;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2];
  const detail = process.argv.includes('--detail');
  const captures = readCaptures(folder);
  const fixed = (value, digits = 2) =>
    value.toFixed(digits).padStart(digits + 5);
  // The sigma per unit that fits best, over the rows whose edge fits inside
  // the view and where the source asks for a pt of sigma or more.
  let top = 0;
  let bottom = 0;
  let fitted = 0;
  for (const { scene, rows } of captures) {
    for (const row of rows) {
      const perUnit = iosSigma(scene, row.position) / SIGMA_PER_AMOUNT;
      if (row.clipped || perUnit * 2 < 1) continue;
      top += row.sigma * perUnit;
      bottom += perUnit * perUnit;
      fitted++;
    }
  }
  console.log(
    `${fixed(top / bottom, 3).trim()} pt of sigma per unit fits ${fitted} rows of ${captures.length} captures best.` +
      ` ios-curve.mjs has ${SIGMA_PER_AMOUNT}.\n`
  );
  for (const { id, scene, rows } of captures) {
    let worst = 0;
    let worstAt = 0;
    let read = 0;
    for (const row of rows) {
      // A row whose edge is wider than the view reads wrong.
      if (row.clipped) continue;
      read++;
      const gap = row.sigma - iosSigma(scene, row.position);
      if (Math.abs(gap) > Math.abs(worst))
        [worst, worstAt] = [gap, row.position];
    }
    console.log(
      `${id.padEnd(34)} ${String(read).padStart(2)} of ${rows.length} rows fit in the view` +
        `  worst gap from ${SIGMA_PER_AMOUNT} x amount x mask ${fixed(worst)} pt at ${fixed(100 * worstAt, 0)}%` +
        `  misfit up to ${fixed(100 * Math.max(...rows.map((row) => row.rms)), 1)}%`
    );
    // The rows wider than the view, read with their levels held: the reading over the curve, by how strong the curve is there.
    const wide = rows.filter((row) => row.wide && row.wide.rms < 0.015);
    if (wide.length) {
      const ratios = (from, to) => {
        const inside = wide
          .map((row) => [iosSigma(scene, row.position), row.wide.sigma])
          .filter(([expected]) => expected >= from && expected < to)
          .map(([expected, read]) => read / expected);
        return inside.length
          ? `${fixed(Math.min(...inside), 3).trim()} to ${fixed(Math.max(...inside), 3).trim()}`
          : 'no rows';
      };
      console.log(
        `    wider than the view, levels held: the reading over the curve is ${ratios(0, 110)} under 110 pt,` +
          ` ${ratios(110, 130)} from 110 to 130 pt and ${ratios(130, Infinity)} past 130 pt`
      );
    }
    if (!detail) continue;
    for (let k = 0; k < rows.length; k += 3) {
      const row = rows[k];
      const expected = iosSigma(scene, row.position);
      console.log(
        `    ${fixed(100 * row.position, 1)}%  source ${fixed(expected)}  capture ${fixed(row.sigma)}` +
          `  gap ${fixed(row.sigma - expected)}  misfit ${fixed(100 * row.rms, 1)}%` +
          (row.wide
            ? `  wider than the view: ${fixed(row.wide.sigma)} with the levels held, misfit ${fixed(100 * row.wide.rms, 1)}%`
            : row.clipped
              ? '  wider than the view'
              : '')
      );
    }
  }
  const at = process.argv.indexOf('--out');
  if (at > 0) fs.writeFileSync(process.argv[at + 1], JSON.stringify(captures));
}
