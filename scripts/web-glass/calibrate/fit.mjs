// Fits the values of the web glass that no probe pins down against iOS
// captures: it draws the dev scenes in Chrome with one value changed at a
// time and keeps a change that brings the picture closer to iOS.
//
//   node calibrate/fit.mjs --ref <ios captures> [--src <checkout>]
//     [--group clear|regular-light|regular-dark]   one glass type and scheme, default all three in turn
//     [--rounds 2]              passes over the values, each with half the step of the one before
//     [--start <json|@file>]    values to start from, as an earlier run printed them
//     [--score-only]            score the start values and stop
//     [--out <file.json>]       write the result
//     [--port <n>]              port of the page's server
//
// What is fitted, and what is not: the lens, the tone, the frost's share, the
// blur of regular glass and the tint rule are measured on probe scenes (flat
// colours, patches, ramps and a step edge behind the glass) and stay as
// src/glassLook.ts has them. A mean difference per pixel would trade them for
// blur: left free, every blur ends at its upper bound. What a probe gives less
// well is fitted here, inside the bounds the probes allow: how strong the rim
// light, the hairline and the shadow are.
//
// Some dev scenes are held out: the fit never sees them, and the script
// reports their score next to the fitted scenes', before and after.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openWebCapture } from './capture-web.mjs';
import { sceneKind, scoreScene } from './score.mjs';
import { readPng } from './util/png.mjs';
import { REPO, loadScenes, parseArgs } from './util/scenes.mjs';
import { readLook } from './util/web.mjs';

/** Dev scenes the fit does not use: one of each kind of difficulty. */
export const HELD_OUT = [
  'small-clear-detail',
  'pill-clear-grid',
  'card-clear-photo-dark',
  'tint-blue-clear-dark',
  'unequal-regular-photo',
  'tint-orange-regular-photo',
  'mixed-regular-dark',
  'merge2-spacing24-grid',
  'merge3-spacing24-photo',
];

const white = (alpha) => `rgba(255, 255, 255, ${alpha})`;
const black = (alpha) => `rgba(0, 0, 0, ${alpha})`;
// The same two as in src/glassLook.ts.
const rim = (edge, line, glow, reach) =>
  [1, -1]
    .map(
      (side) =>
        `inset 0 ${side * 0.5}px 0 0 ${white(edge)}, inset 0 ${side}px 0 0 ${white(line)}, ` +
        `inset 0 ${side * (reach + 1)}px ${reach}px ${-reach}px ${white(glow)}`
    )
    .join(', ');
const hairline = (alpha) => `0.5px 0 0 0 ${black(alpha)}, -0.5px 0 0 0 ${black(alpha)}`;

/**
 * One group per glass type and scheme: the values it fits, each with its
 * bounds and first step, the look they make, and the scenes that show it.
 */
const GROUPS = {
  clear: {
    // iOS draws clear glass the same in both schemes, so they share one fit.
    looks: [['clear', 'light'], ['clear', 'dark']],
    scenes: (scene) => views(scene).every((view) => view.glassType === 'clear'),
    values: {
      blur: [1.2, 1.0, 1.4, 0.1],
      rimEdge: [0.37, 0, 0.9, 0.1],
      rimLine: [0.18, 0, 0.9, 0.08],
      rimGlow: [0.26, 0, 0.6, 0.06],
      hairline: [0.3, 0, 0.9, 0.12],
    },
    look: (v) => ({
      blur: { thin: v.blur, thick: v.blur },
      rim: rim(v.rimEdge, v.rimLine, v.rimGlow, 5),
      hairline: hairline(v.hairline),
    }),
  },
  'regular-light': {
    looks: [['regular', 'light']],
    scenes: (scene) => scene.scheme === 'light' && views(scene).every((view) => view.glassType === 'regular'),
    values: {
      rimEdge: [0.12, 0, 0.9, 0.08],
      rimLine: [0.18, 0, 0.9, 0.08],
      rimGlow: [0.17, 0, 0.6, 0.05],
      hairline: [0.2, 0, 0.9, 0.1],
      ring: [0.12, 0, 0.6, 0.05],
      castThin: [0.018, 0, 0.05, 0.008],
      castThick: [0.11, 0.06, 0.16, 0.02],
    },
    look: (v) => ({
      rim: `${rim(v.rimEdge, v.rimLine, v.rimGlow, 3.5)}, inset 0 6px 14px ${black(0.04)}`,
      hairline: `${hairline(v.hairline)}, 0 0 0 0.5px ${black(v.ring)}`,
      cast: { thin: { y: 3, blur: 8, alpha: v.castThin }, thick: { y: 8.5, blur: 34, alpha: v.castThick } },
    }),
  },
  'regular-dark': {
    looks: [['regular', 'dark']],
    scenes: (scene) => scene.scheme === 'dark' && views(scene).every((view) => view.glassType === 'regular'),
    // Only two dev scenes show it, so only what they can tell apart is fitted.
    values: {
      rimEdge: [0.14, 0, 0.9, 0.06],
      rimLine: [0.13, 0, 0.9, 0.06],
      rimGlow: [0.11, 0, 0.6, 0.05],
      hairline: [0.7, 0, 1, 0.15],
      castThick: [0.18, 0.08, 0.25, 0.03],
    },
    look: (v) => ({
      rim: rim(v.rimEdge, v.rimLine, v.rimGlow, 4),
      hairline: hairline(v.hairline),
      cast: { thin: { y: 3, blur: 8, alpha: 0.018 }, thick: { y: 9, blur: 36, alpha: v.castThick } },
    }),
  },
};

function views(scene) {
  return [...(scene.views ?? []), ...(scene.groups ?? []).flatMap((group) => group.views)];
}

const round = (value, digits = 3) => Number(value.toFixed(digits));
const mean = (list) => (list.length > 0 ? list.reduce((sum, value) => sum + value, 0) / list.length : null);

async function main() {
  const args = parseArgs(process.argv.slice(2), ['score-only']);
  if (!args.ref) {
    console.error('Usage: node calibrate/fit.mjs --ref <ios captures> [--src <checkout>] [--group <name>] [--rounds 2] [--start <json|@file>] [--score-only] [--out <file.json>] [--port <n>]');
    process.exit(2);
  }
  const names = args.group ? [args.group] : Object.keys(GROUPS);
  for (const name of names) if (!GROUPS[name]) throw new Error(`--group is one of ${Object.keys(GROUPS).join(', ')}`);
  const rounds = args.rounds ? Number(args.rounds) : 2;
  const start = readLook(args.start) ?? {};
  const all = loadScenes().filter((scene) => ['glass', 'container'].includes(sceneKind(scene)));
  const reference = new Map();
  const ref = (scene) => {
    if (!reference.has(scene.id)) reference.set(scene.id, readPng(path.join(args.ref, `${scene.id}.png`)));
    return reference.get(scene.id);
  };
  const web = await openWebCapture({ engine: 'chromium', src: args.src ?? REPO, port: args.port ? Number(args.port) : 0 });
  const result = { ref: path.resolve(args.ref), src: web.info.src, srcCommit: web.info.srcCommit, browser: web.info.browserVersion, heldOut: HELD_OUT, groups: {} };
  let captures = 0;

  /** The mean glass score of `scenes` drawn with `look`, in percent. */
  async function score(scenes, look) {
    const scores = {};
    for (const scene of scenes) {
      const { image } = await web.capture(scene, { look });
      scores[scene.id] = scoreScene(ref(scene), image, scene).glass;
      captures++;
    }
    return scores;
  }

  try {
    for (const name of names) {
      const group = GROUPS[name];
      const shown = all.filter(group.scenes);
      const fitted = shown.filter((scene) => !HELD_OUT.includes(scene.id));
      const held = shown.filter((scene) => HELD_OUT.includes(scene.id));
      const values = Object.fromEntries(Object.entries(group.values).map(([key, [first]]) => [key, start[name]?.[key] ?? first]));
      const lookOf = (v) => {
        const patch = {};
        for (const [type, scheme] of group.looks) patch[type] = { ...patch[type], [scheme]: group.look(v) };
        return patch;
      };
      const cost = async (v) => mean(Object.values(await score(fitted, lookOf(v))));
      console.log(`\n${name}: ${fitted.length} scenes to fit (${fitted.map((scene) => scene.id).join(', ')}), ${held.length} held out`);
      const before = { fitted: await cost(values), held: mean(Object.values(await score(held, lookOf(values)))) };
      console.log(`  start: fitted ${before.fitted.toFixed(3)}%, held out ${before.held === null ? '-' : before.held.toFixed(3) + '%'}`);
      let best = before.fitted;
      if (!args['score-only']) {
        for (let pass = 0; pass < rounds; pass++) {
          for (const [key, [, low, high, step]] of Object.entries(group.values)) {
            const size = step / 2 ** pass;
            // Walk one way while it helps, else the other way.
            for (const direction of [1, -1]) {
              let moved = false;
              for (;;) {
                const next = round(Math.min(Math.max(values[key] + direction * size, low), high));
                if (next === values[key]) break;
                const trial = await cost({ ...values, [key]: next });
                // Less than this is what two captures of one look can differ by in the mean.
                if (trial > best - 0.002) break;
                values[key] = next;
                best = trial;
                moved = true;
                console.log(`  ${key} = ${next}: ${trial.toFixed(3)}%`);
              }
              if (moved) break;
            }
          }
        }
      }
      const scores = await score(shown, lookOf(values));
      const after = {
        fitted: mean(fitted.map((scene) => scores[scene.id])),
        held: mean(held.map((scene) => scores[scene.id])),
      };
      console.log(`  end:   fitted ${after.fitted.toFixed(3)}%, held out ${after.held === null ? '-' : after.held.toFixed(3) + '%'}`);
      console.log(`  values: ${JSON.stringify(values)}`);
      result.groups[name] = { values, before, after, scenes: scores, look: lookOf(values) };
    }
  } finally {
    await web.close();
  }
  console.log(`\n${captures} captures. To start again from here: --start '${JSON.stringify(Object.fromEntries(Object.entries(result.groups).map(([name, group]) => [name, group.values])))}'`);
  if (args.out) {
    fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
    fs.writeFileSync(args.out, JSON.stringify(result, null, 2) + '\n');
    console.log(`Wrote ${args.out}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
