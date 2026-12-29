// Scores rules for how glass merges in a LiquidGlassContainer against iOS
// captures of two circles side by side (scene ids merge2-spacing<N>-grid).
// The outline of each group is read off the capture as the first and last
// pixel of every column that differs from the bare backdrop, and compared
// with the outline a rule gives: as a root mean square distance in pt, and
// by whether the rule joins the same groups with a bridge as iOS does.
//
// Usage: node probe/merge-fit.mjs <folder with the captures and bare-grid.png>
import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';

const folder = process.argv[2];
if (!folder) {
  console.error('usage: node probe/merge-fit.mjs <captures folder>');
  process.exit(1);
}
const SCALE = 3; // px per pt in the captures
const THRESHOLD = 12; // a pixel this far from the backdrop is glass
const EDGE = 0.5; // the rim reads as glass half a pt past the outline

const read = (name) => PNG.sync.read(fs.readFileSync(path.join(folder, name)));
const bare = read('bare-grid.png');

/** Half the height of the glass in every column between the two centres, in pt. */
function outline(image, views) {
  const [a, b] = views;
  const centre = a.y + a.height / 2;
  const columns = [];
  for (let px = (a.x + a.radius) * SCALE; px < (b.x + b.radius) * SCALE; px++) {
    let first = -1;
    let last = -1;
    for (let py = (a.y - 14) * SCALE; py < (a.y + a.height + 14) * SCALE; py++) {
      const i = (py * image.width + px) * 4;
      const difference = Math.max(
        Math.abs(image.data[i] - bare.data[i]),
        Math.abs(image.data[i + 1] - bare.data[i + 1]),
        Math.abs(image.data[i + 2] - bare.data[i + 2])
      );
      if (difference > THRESHOLD) {
        if (first < 0) first = py;
        last = py;
      }
    }
    const up = first < 0 ? 0 : centre - first / SCALE;
    const down = last < 0 ? 0 : (last + 1) / SCALE - centre;
    // A line of the backdrop can hide one side of the outline, not both.
    const half = Math.abs(up - down) < 1.5 ? (up + down) / 2 : Math.max(up, down);
    columns.push({ x: (px + 0.5) / SCALE, half });
  }
  return columns;
}

/** Two circles joined by closing the gap with a disc of `fillet`: half the height at x. */
function closed(x, middle, apart, radius, fillet) {
  const circle = (cx) => {
    const v = (radius + EDGE) ** 2 - (x - cx) ** 2;
    return v > 0 ? Math.sqrt(v) : 0;
  };
  let half = Math.max(circle(middle - apart), circle(middle + apart));
  const rise2 = (radius + fillet) ** 2 - apart * apart;
  if (fillet > 0 && rise2 > 0) {
    const rise = Math.sqrt(rise2);
    if (Math.abs(x - middle) <= (apart * fillet) / (radius + fillet)) {
      const v = (fillet - EDGE) ** 2 - (x - middle) ** 2;
      half = Math.max(half, v > 0 ? rise - Math.sqrt(v) : rise);
    }
  }
  return half;
}

/** Two circles joined by a quadratic smooth minimum of radius k: half the height at x. */
function smoothed(x, middle, apart, radius, k) {
  const distance = (y) => {
    const a = Math.hypot(x - (middle - apart), y) - radius - EDGE;
    const b = Math.hypot(x - (middle + apart), y) - radius - EDGE;
    if (!(k > 0)) return Math.min(a, b);
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.min(a, b) - (h * h * k) / 4;
  };
  if (distance(0) >= 0) return 0;
  let low = 0;
  let high = 60;
  for (let n = 0; n < 24; n++) {
    const y = (low + high) / 2;
    if (distance(y) < 0) low = y;
    else high = y;
  }
  return low;
}

const cases = [];
for (const file of fs.readdirSync(folder)) {
  if (!/^merge2-spacing\d+-grid\.json$/.test(file)) continue;
  const scene = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
  const image = read(file.replace('.json', '.png'));
  for (const group of scene.groups) {
    if (!(group.spacing > 0)) continue;
    const [a, b] = group.views;
    const gap = b.x - (a.x + a.width);
    cases.push({
      spacing: group.spacing,
      gap,
      radius: a.radius,
      apart: a.radius + gap / 2,
      middle: (a.x + a.width + b.x) / 2,
      columns: outline(image, group.views),
    });
  }
}
cases.sort((a, b) => a.spacing - b.spacing || a.gap - b.gap);

/** Whether the glass is one piece across the middle of the gap. */
const bridged = (half) => half > 1.5;

function score(rule) {
  let total = 0;
  const wrong = [];
  for (const c of cases) {
    let sum = 0;
    for (const column of c.columns) sum += (rule(column.x, c) - column.half) ** 2;
    total += sum / c.columns.length;
    const middle = c.columns.filter((column) => Math.abs(column.x - c.middle) < 0.6);
    const onIos = bridged(Math.min(...middle.map((column) => column.half)));
    // The rule's outline is grown by EDGE as the capture's is, so compare it bare.
    const onRule = rule(c.middle, c) - EDGE > 0;
    if (onIos !== onRule) wrong.push(`s${c.spacing}/g${c.gap}`);
  }
  const rms = Math.sqrt(total / cases.length).toFixed(2);
  const bridges = wrong.length ? `wrong for ${wrong.join(' ')}` : 'as iOS';
  return `${rms}   ${bridges}`;
}

console.log(`${cases.length} groups: ${cases.map((c) => `s${c.spacing}/g${c.gap}`).join(' ')}`);
console.log('rule                         rms, pt  bridges');
console.log('no merging                  ', score((x, c) => closed(x, c.middle, c.apart, c.radius, 0)));
for (const share of [0.3, 0.33, 0.34, 0.35, 0.36, 0.38, 0.4, 0.42, 0.46, 0.5]) {
  console.log(
    `disc of ${share.toFixed(2)} x spacing     `,
    score((x, c) => closed(x, c.middle, c.apart, c.radius, share * c.spacing))
  );
}
for (const share of [0.6, 0.8, 1]) {
  console.log(
    `smooth minimum, ${share.toFixed(1)} x spacing`,
    score((x, c) => smoothed(x, c.middle, c.apart, c.radius, share * c.spacing))
  );
}
