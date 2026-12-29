// Writes the dev scene list, example/src/calibrate/scenes.dev.json: the scenes
// the web glass is fitted on. Scenes it is judged on are written by someone
// else, in the same format, and are not in this repository.
// Usage: node calibrate/make-scenes.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '..', '..', '..', 'example', 'src', 'calibrate', 'scenes.dev.json');

const scenes = [];
const scene = (id, backdrop, scheme, parts) => scenes.push({ id, backdrop, scheme, ...parts });

// The shapes, by where their top left corner goes.
const pill = (x, y) => ({ x, y, width: 358, height: 64, radius: 32 });
const circle = (x, y) => ({ x, y, width: 56, height: 56, radius: 28 });
const card = (x, y) => ({ x, y, width: 300, height: 180, radius: 28 });
const button = (x, y) => ({ x, y, width: 120, height: 44, radius: 22 });
const panel = (y) => ({ x: 0, y, width: 390, height: 300, radius: 40 });
const glass = (shape, glassType, more = {}) => ({ ...shape, glassType, ...more });

// A scene with no glass per backdrop: its capture must equal the backdrop
// file, which measures the harness itself.
for (const backdrop of ['photo', 'grid', 'light', 'dark', 'detail', 'edges']) {
  scene(`bare-${backdrop}`, backdrop, backdrop === 'dark' ? 'dark' : 'light', { kind: 'check' });
}

// Shapes, clear and regular, over the photo and over the grid.
for (const type of ['clear', 'regular']) {
  scene(`pill-${type}-photo`, 'photo', 'light', { views: [glass(pill(16, 300), type)] });
  scene(`pill-${type}-grid`, 'grid', 'light', { views: [glass(pill(16, 70), type), glass(pill(16, 368), type)] });
  scene(`card-${type}-photo`, 'photo', 'light', { views: [glass(card(45, 60), type)] });
  scene(`card-${type}-grid`, 'grid', 'light', { views: [glass(card(45, 290), type)] });
  scene(`panel-${type}-photo`, 'photo', 'light', { views: [glass(panel(300), type)] });
  scene(`small-${type}-detail`, 'detail', 'light', {
    views: [
      glass(button(30, 40), type),
      glass(circle(250, 34), type),
      glass(button(135, 168), type),
      glass(circle(60, 234), type),
      glass(button(30, 340), type),
      glass(circle(250, 334), type),
      glass(button(135, 468), type),
      glass(circle(60, 534), type),
    ],
  });
}
scene('circles-clear-grid', 'grid', 'light', {
  views: [glass(circle(60, 40), 'clear'), glass(circle(260, 122), 'clear'), glass(circle(72, 312), 'clear'), glass(circle(262, 472), 'clear')],
});
scene('square-clear-grid', 'grid', 'light', {
  views: [glass({ x: 95, y: 310, width: 200, height: 120, radius: 0 }, 'clear'), glass({ x: 95, y: 40, width: 200, height: 120 }, 'regular')],
});
scene('unequal-clear-grid', 'grid', 'light', {
  views: [glass({ x: 75, y: 300, width: 240, height: 160, radii: [48, 8, 48, 8] }, 'clear')],
});
scene('unequal-regular-photo', 'photo', 'light', {
  views: [glass({ x: 75, y: 250, width: 240, height: 160, radii: [8, 60, 8, 60] }, 'regular')],
});
scene('panel-clear-grid', 'grid', 'light', { views: [glass(panel(150), 'clear')] });

// Light and dark screens, each in its own colour scheme, and the photo in dark.
for (const type of ['clear', 'regular']) {
  scene(`mixed-${type}-light`, 'light', 'light', {
    views: [glass(pill(16, 40), type), glass(card(45, 240), type), glass(circle(310, 500), type)],
  });
  scene(`mixed-${type}-dark`, 'dark', 'dark', {
    views: [glass(pill(16, 40), type), glass(card(45, 240), type), glass(circle(310, 500), type)],
  });
  scene(`card-${type}-photo-dark`, 'photo', 'dark', { views: [glass(card(45, 330), type)] });
}
scene('pill-clear-detail-dark', 'detail', 'dark', { views: [glass(pill(16, 100), 'clear'), glass(pill(16, 400), 'clear')] });

// Tints at three opacities. Each scene holds one tint on three pills, so the
// opacities meet the same kinds of backdrop.
const TINTS = { blue: '#007AFF', orange: '#FF9500', black: '#000000', white: '#FFFFFF' };
const tinted = (type, tint) =>
  [0.3, 0.6, 1].map((opacity, index) => glass(pill(16, 60 + index * 200), type, { tint, opacity }));
scene('tint-blue-clear-photo', 'photo', 'light', { views: tinted('clear', TINTS.blue) });
scene('tint-blue-regular-grid', 'grid', 'light', { views: tinted('regular', TINTS.blue) });
scene('tint-orange-clear-grid', 'grid', 'light', { views: tinted('clear', TINTS.orange) });
scene('tint-orange-regular-photo', 'photo', 'light', { views: tinted('regular', TINTS.orange) });
scene('tint-black-clear-photo', 'photo', 'light', { views: tinted('clear', TINTS.black) });
scene('tint-black-regular-light', 'light', 'light', { views: tinted('regular', TINTS.black) });
scene('tint-white-clear-photo', 'photo', 'light', { views: tinted('clear', TINTS.white) });
scene('tint-white-regular-dark', 'dark', 'dark', { views: tinted('regular', TINTS.white) });
scene('tint-blue-clear-dark', 'dark', 'dark', { views: tinted('clear', TINTS.blue) });

// LiquidGlassContainer: one scene per spacing, with a row of circles per gap.
const GAPS = [0, 8, 16, 32];
const row = (count, gap, y, type) => {
  const width = count * 56 + (count - 1) * gap;
  const left = Math.round((390 - width) / 2);
  return Array.from({ length: count }, (_, index) => glass(circle(left + index * (56 + gap), y), type));
};
for (const spacing of [0, 12, 24, 40]) {
  scene(`merge2-spacing${spacing}-grid`, 'grid', 'light', {
    groups: GAPS.map((gap, index) => ({ spacing, views: row(2, gap, 232 + index * 90, 'clear') })),
  });
  scene(`merge3-spacing${spacing}-photo`, 'photo', 'light', {
    groups: GAPS.map((gap, index) => ({ spacing, views: row(3, gap, 40 + index * 140, 'regular') })),
  });
}

// ProgressiveBlurView over the edge target. The blur varies along the fade,
// and the edge that runs along the fade shows how strong it is at each point.
const PROGRESSIVE = {
  top: { x: 15, y: 20, width: 360, height: 260, direction: 'blurredTopClearBottom' },
  bottom: { x: 15, y: 320, width: 360, height: 260, direction: 'blurredBottomClearTop' },
  left: { x: 15, y: 40, width: 170, height: 520, direction: 'blurredLeftToClearRight' },
  right: { x: 205, y: 40, width: 170, height: 520, direction: 'blurredRightToClearLeft' },
};
const progressive = (place, blurAmount, fadeCurve, more = {}) => ({ ...PROGRESSIVE[place], blurAmount, fadeCurve, ...more });
for (const fadeCurve of ['easeIn', 'smooth']) {
  for (const amount of [10, 20, 48, 80]) {
    scene(`progressive-top-${amount}-${fadeCurve}`, 'edges', 'light', { progressive: [progressive('top', amount, fadeCurve)] });
  }
}
scene('progressive-left-20-easeIn', 'edges', 'light', { progressive: [progressive('left', 20, 'easeIn')] });
scene('progressive-left-48-smooth', 'edges', 'light', { progressive: [progressive('left', 48, 'smooth')] });
scene('progressive-bottom-20-easeIn', 'edges', 'light', { progressive: [progressive('bottom', 20, 'easeIn')] });
scene('progressive-right-20-smooth-dark', 'edges', 'dark', { progressive: [progressive('right', 20, 'smooth')] });
scene('progressive-top-20-offset', 'edges', 'light', { progressive: [progressive('top', 20, 'easeIn', { startOffset: 0.4 })] });
scene('progressive-header-photo', 'photo', 'light', {
  progressive: [{ x: 0, y: 0, width: 390, height: 180, blurAmount: 20, direction: 'blurredTopClearBottom', fadeCurve: 'easeIn' }],
});
scene('progressive-footer-detail-dark', 'detail', 'dark', {
  progressive: [{ x: 0, y: 420, width: 390, height: 180, blurAmount: 20, direction: 'blurredBottomClearTop', fadeCurve: 'smooth' }],
});

const ids = new Set(scenes.map((item) => item.id));
if (ids.size !== scenes.length) throw new Error('two scenes share an id');
fs.writeFileSync(out, JSON.stringify(scenes, null, 2) + '\n');
console.log(`${scenes.length} scenes (${scenes.filter((item) => item.kind !== 'check').length} without the checks) in ${path.relative(process.cwd(), out)}`);
