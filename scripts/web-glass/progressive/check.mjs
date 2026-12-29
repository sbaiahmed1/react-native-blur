// A check without a browser: the curve the library aims at is the one read
// from the Swift source here, and the model of each engine reads the
// library's stack within reach of it. Fast enough to run while changing
// src/progressiveStack.ts, before any screenshot.
// Usage: node check.mjs
import { iosSigma } from './ios-curve.mjs';
import { loadStack } from './library.mjs';
import { ENGINES, modelSigma } from './model.mjs';

const stack = await loadStack();
const NAMES = { chrome: 'blink', safari: 'webkit', firefox: 'gecko' };
const DIRECTIONS = [
  'blurredTopClearBottom',
  'blurredBottomClearTop',
  'blurredLeftToClearRight',
  'blurredRightToClearLeft',
  'blurredCenterClearTopAndBottom',
  'blurredTopAndBottomClearCenter',
];

let off = 0;
for (const direction of DIRECTIONS) {
  for (const curve of ['easeIn', 'smooth']) {
    for (const offset of [0, 0.25, 0.6, 1]) {
      for (let position = 0; position <= 1; position += 1 / 64) {
        const scene = { amount: 30, direction, offset, curve };
        const gap =
          stack.progressiveSigmaAt(direction, offset, 30, curve, position) -
          iosSigma(scene, position);
        off = Math.max(off, Math.abs(gap));
      }
    }
  }
}
console.log(
  `the library's curve is ${off.toFixed(4)} px from the curve of ios-curve.mjs at most`
);
if (off > 1e-6) process.exitCode = 1;

console.log(
  '\nworst gap of the model from the iOS curve in px, by length of the view'
);
for (const [name, engine] of Object.entries(NAMES)) {
  for (const amount of [4, 10, 20, 48, 80]) {
    for (const curve of ['easeIn', 'smooth']) {
      const scene = {
        amount,
        curve,
        direction: 'blurredTopClearBottom',
        offset: 0,
      };
      const cells = [120, 260, 400, 800].map((length) => {
        const options = { length, engine, devicePixelRatio: 2 };
        const layers = stack.solveProgressiveStack(
          scene.direction,
          0,
          amount,
          curve,
          options
        );
        const rows = modelSigma(layers, length, ENGINES[name], {
          count: 61,
          rowStep: Math.max(0.5, length / 600),
          devicePixelRatio: 2,
        });
        let worst = 0;
        for (const row of rows) {
          const gap = row.sigma - iosSigma(scene, row.position);
          if (Math.abs(gap) > Math.abs(worst)) worst = gap;
        }
        return `${String(length).padStart(4)} px: ${worst.toFixed(1).padStart(6)} (${layers.length} layers)`;
      });
      console.log(
        `${name.padEnd(8)} amount ${String(amount).padStart(3)} ${curve.padEnd(6)}  ${cells.join('  ')}`
      );
    }
  }
}
