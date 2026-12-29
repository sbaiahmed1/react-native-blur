// Measures what src/progressiveStack.ts has to know about a browser engine:
// how exactly it draws one blur, how two stacked blurs and two blur()
// functions in one backdrop-filter compound, how much of a layer a mask alpha
// shows, and what a blur reads past the border of its element. Run it again
// when an engine changes.
// Usage: node probe.mjs <chrome|firefox|safari> [--headed] [--udid <simulator>] [--shots dir]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { measure } from './measure.mjs';
import { measureSafari } from './safari.mjs';
import { DEFAULTS, MARGIN, sceneSize } from './scene.mjs';
import { blurredStep, fitWideEdge, locateStage, readPng } from './sigma.mjs';

const [engine] = process.argv.slice(2);
const flag = (name) => {
  const at = process.argv.indexOf(name);
  return at < 0 ? undefined : process.argv[at + 1];
};
const shots =
  flag('--shots') ??
  fs.mkdtempSync(path.join(os.tmpdir(), 'progressive-probe-'));
const acrossFor = (sigma) =>
  Math.max(480, Math.min(1900, Math.ceil((8 * sigma) / 16) * 16));

// One image px per CSS px, so a radius in px is a radius in device px.
const scene = (props) => ({ ...DEFAULTS, along: 80, scale: 1, ...props });
const SINGLES = [
  4, 8, 8.5, 12, 16, 17, 20, 24, 32, 34, 35, 40, 56, 64, 68, 70, 72, 80, 96,
  110, 128, 134, 142, 146, 160, 200,
];
const PAIRS = [
  [6, 10.4],
  [12, 20.8],
  [24, 41.6],
  [48, 83.1],
  [20, 20],
  [40, 40],
];
const CHAINS = [
  [20, 2],
  [49, 2],
  [49, 4],
  [98, 2],
];
const ALPHAS = [0.25, 0.5, 0.75];
// Blurs wider than a view 360 px across, the width of the views in the native captures.
const WIDE = [60, 90, 107, 130, 153];
const BORDERS = [
  [20, 6],
  [20, 10],
  [40, 12],
  [40, 20],
];

const scenes = [
  ...SINGLES.map((sigma) =>
    scene({ mode: 'plain', sigma, across: acrossFor(sigma) })
  ),
  ...PAIRS.map((radii) =>
    scene({
      mode: 'stack',
      layers: radii.map((r) => ({ r })),
      across: acrossFor(Math.hypot(...radii)),
    })
  ),
  ...CHAINS.map(([sigma, count]) =>
    scene({
      mode: 'plain',
      filter: new Array(count).fill(`blur(${sigma}px)`).join(' '),
      across: acrossFor(sigma * Math.sqrt(count)),
    })
  ),
  ...ALPHAS.flatMap((alpha) =>
    // The same mask on a blur and on a plain white element, which tells what the mask does to the blur from what the screenshot does to a mask.
    [undefined, '#ffffff'].map((fill) =>
      scene({
        mode: 'plain',
        sigma: 40,
        fill,
        mask: `linear-gradient(rgba(0, 0, 0, ${alpha}), rgba(0, 0, 0, ${alpha}))`,
        across: 480,
      })
    )
  ),
  ...BORDERS.map(([sigma, band]) =>
    scene({ mode: 'border', sigma, band, across: 480, along: 320 })
  ),
  ...WIDE.map((sigma) =>
    scene({ mode: 'plain', sigma, across: 360, along: 260 })
  ),
].map((item, index) => ({ ...item, id: index + 1 }));

const options = { shots, name: 'probe' };
const run =
  engine === 'safari'
    ? await measureSafari(flag('--udid'), scenes, options)
    : await measure(engine, scenes, {
        ...options,
        headed: process.argv.includes('--headed'),
      });
const middle = (result) => result.rows[result.rows.length >> 1].sigma;
const fixed = (value, digits = 3) => value.toFixed(digits);
/** A pixel of the screenshot of scene `id`, at a point of its view in CSS px. */
const pixelOf = (id) => {
  const image = readPng(path.join(shots, `${engine}-probe-${id}.png`));
  const located = locateStage(image, scenes[id - 1]);
  return (x, y) => {
    const [px, py] = located.toImage(MARGIN + x, MARGIN + y);
    return image.data[(Math.floor(py) * image.width + Math.floor(px)) * 4];
  };
};

console.log(
  `\n== ${run.engine} ${run.version}, ${fixed(run.results[0].scale, 2)} image px per CSS px`
);
console.log('\none blur: the sigma drawn over the sigma asked for');
console.log(
  SINGLES.map(
    (sigma, k) => `${sigma}: ${fixed(middle(run.results[k]) / sigma)}`
  ).join('   ')
);

console.log(
  '\ntwo stacked blurs a under b: sigma^2 = a^2 + b^2 + compound x a x b'
);
PAIRS.forEach(([a, b], k) => {
  const read = middle(run.results[SINGLES.length + k]);
  console.log(
    `  ${a} under ${b}: reads ${fixed(read, 2)}, the root of the sum of squares is ${fixed(Math.hypot(a, b), 2)},` +
      ` compound ${fixed((read * read - a * a - b * b) / (a * b))}`
  );
});

console.log('\nblur() functions chained in one backdrop-filter');
CHAINS.forEach(([sigma, count], k) => {
  const read = middle(run.results[SINGLES.length + PAIRS.length + k]);
  console.log(
    `  ${count} of ${sigma} px: reads ${fixed(read, 2)}, the root of the sum of squares is ${fixed(sigma * Math.sqrt(count), 2)}`
  );
});

console.log(
  '\na mask of one alpha: the share that shows of a blur of 40 px, and of a plain white element'
);
ALPHAS.forEach((alpha, k) => {
  const id = SINGLES.length + PAIRS.length + CHAINS.length + 2 * k + 1;
  const { width, height } = sceneSize(scenes[id - 1]);
  const blurred = pixelOf(id);
  // The sharp part of the mix is the step that is left at the edge.
  const step =
    blurred(width / 2 + 1.5, height / 2) - blurred(width / 2 - 1.5, height / 2);
  const share =
    1 - step / (blurred(width - 4, height / 2) - blurred(4, height / 2));
  const white = (pixelOf(id + 1)(40, height / 2) - 0x20) / (255 - 0x20);
  console.log(
    `  alpha ${alpha}: the blur shows ${fixed(share)}, alpha to the power ${fixed(Math.log(share) / Math.log(alpha), 2)},` +
      ` and the white element ${fixed(white)}`
  );
});

console.log(
  '\na dark band along the top border under a blur: the row at the border reads'
);
BORDERS.forEach(([sigma, band], k) => {
  const id =
    SINGLES.length + PAIRS.length + CHAINS.length + 2 * ALPHAS.length + k + 1;
  const pixel = pixelOf(id);
  const { width } = sceneSize(scenes[id - 1]);
  const light = blurredStep(-band / sigma, 1);
  const level = (share) => Math.round(0x20 + (0xe0 - 0x20) * share);
  console.log(
    `  sigma ${sigma}, band ${band} px: ${pixel(width / 2, 0.6)}` +
      `   (mirrored backdrop ${level(2 * light)}, border row repeated ${level(light)},` +
      ` nothing read ${level(light / 0.5)} at the border and ${level(blurredStep((sigma / 2 - band) / sigma, 1) / blurredStep(0.5, 1))}` +
      ` half a sigma in, where it reads ${pixel(width / 2, sigma / 2)})`
  );
});

console.log(
  '\na blur wider than its view, 360 px across, read with the two levels held (fitWideEdge)'
);
WIDE.forEach((sigma, k) => {
  const id =
    SINGLES.length +
    PAIRS.length +
    CHAINS.length +
    2 * ALPHAS.length +
    BORDERS.length +
    k +
    1;
  const pixel = pixelOf(id);
  const xs = [];
  const vs = [];
  for (let x = 2; x <= 358; x += 0.5) {
    xs.push(x - 180);
    vs.push(pixel(x, 130));
  }
  const read = fitWideEdge(xs, vs, 180, 0x20, 0xe0);
  console.log(
    `  ${sigma} px: reads ${fixed(read.sigma, 1)}, misfit ${fixed(100 * read.rms, 2)}%`
  );
});
