import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { backdropCheck, findFrame, frameProblem, isBlank, readCode, settle } from '../util/frame.mjs';
import { distanceField, rectDistance } from '../util/mask.mjs';
import { compare, createImage, crop, decodePng, displayP3ToSrgb, encodePng, isDisplayP3, pngColorInfo } from '../util/png.mjs';
import {
  BACKDROP_DIR,
  BACKDROP_IDS,
  CODE_BITS,
  CODE_CELL_WIDTH,
  CODE_HEIGHT,
  CODE_INSET,
  FRAME_BAR,
  FRAME_GAP,
  encodeSpec,
  loadScenes,
  sceneCode,
  selectScenes,
} from '../util/scenes.mjs';
import { scoreFolders, scoreScene } from '../score.mjs';
import { drawsBackdropFilter } from '../util/web.mjs';

const fill = (image, left, top, width, height, [r, g, b]) => {
  for (let y = top; y < top + height; y++) {
    for (let x = left; x < left + width; x++) {
      const i = (y * image.width + x) * 4;
      image.data[i] = r;
      image.data[i + 1] = g;
      image.data[i + 2] = b;
    }
  }
};

// A screenshot as the app and the page draw it: the upper bar's corner at
// `left`, `top`, the scene one flat colour between the bars, and the strip
// showing `code` (or a state).
function screenshot({ left = 3, top = 186, scale = 3, code = 0, strip = 'code', sceneColour = [90, 120, 150] } = {}) {
  const image = createImage(1206, 2622);
  fill(image, 0, 0, image.width, image.height, [242, 242, 247]);
  const sceneTop = top + (FRAME_BAR + FRAME_GAP) * scale;
  const lowerBar = sceneTop + (600 + FRAME_GAP) * scale;
  fill(image, left, top, 390 * scale, FRAME_BAR * scale, [255, 0, 255]);
  fill(image, left, lowerBar, 390 * scale, FRAME_BAR * scale, [255, 0, 255]);
  fill(image, left, sceneTop, 390 * scale, 600 * scale, sceneColour);
  for (let bit = 0; bit < CODE_BITS; bit++) {
    const on = Math.floor(code / 2 ** (CODE_BITS - 1 - bit)) % 2 === 1;
    const colour = strip === 'loading' ? [255, 0, 0] : strip === 'failed' ? [255, 255, 0] : on ? [0, 255, 0] : [0, 0, 255];
    fill(image, left + (CODE_INSET + bit * CODE_CELL_WIDTH) * scale, lowerBar + FRAME_BAR * scale, CODE_CELL_WIDTH * scale, CODE_HEIGHT * scale, colour);
  }
  return image;
}

test('the frame gives the scene and the strip gives the code', () => {
  for (const [left, top] of [[3, 186], [24, 0], [0, 411]]) {
    const shot = screenshot({ left, top, code: 0xa5c3 });
    const frame = findFrame(shot);
    assert.deepEqual(frame, { left, top: top + 12 + 120, width: 1170, height: 1800, scale: 3 });
    assert.equal(frameProblem(frame), null);
    assert.equal(readCode(shot, frame), 0xa5c3);
  }
  assert.equal(readCode(screenshot({ code: 1 }), findFrame(screenshot({ code: 1 }))), 1);
});

test('the strip tells loading and failed apart from a code', () => {
  const loading = screenshot({ strip: 'loading' });
  assert.equal(readCode(loading, findFrame(loading)), 'loading');
  const failed = screenshot({ strip: 'failed' });
  assert.equal(readCode(failed, findFrame(failed)), 'failed');
});

test('a screenshot without the frame, or at another scale, is refused', () => {
  assert.equal(findFrame(createImage(1206, 2622)), null);
  assert.match(frameProblem(null), /no magenta frame/);
  assert.match(frameProblem(findFrame(screenshot({ scale: 2 }))), /not 1170x1800/);
});

test('a frame survives magenta that is not exactly #FF00FF', () => {
  // Display P3 samples of sRGB magenta, as an unconverted wide-gamut screenshot holds them.
  const shot = screenshot({ code: 7 });
  for (let i = 0; i < shot.data.length; i += 4) {
    if (shot.data[i] === 255 && shot.data[i + 1] === 0 && shot.data[i + 2] === 255) {
      shot.data[i] = 234;
      shot.data[i + 1] = 51;
      shot.data[i + 2] = 246;
    }
  }
  assert.equal(frameProblem(findFrame(shot)), null);
});

// The same screenshot once the bars and the strip are hidden.
function bare(sceneColour) {
  const image = screenshot({ sceneColour });
  for (let i = 0; i < image.data.length; i += 4) {
    const [r, g, b] = image.data.subarray(i, i + 3);
    const marker = (r === 255 && g === 0 && b === 255) || (r === 0 && g === 255 && b === 0) || (r === 0 && g === 0 && b === 255);
    if (marker) image.data.set([242, 242, 247], i);
  }
  return image;
}

test('settling finds the scene by its markers, has them hidden and waits for the picture to stop changing', async () => {
  const shots = [
    screenshot({ code: 5, sceneColour: [1, 1, 1] }), // the scene before
    screenshot({ code: 9, strip: 'loading' }),
    screenshot({ code: 9, sceneColour: [10, 10, 10] }), // found here
    screenshot({ code: 9, sceneColour: [10, 10, 10] }), // the bars are still up
    bare([20, 20, 20]),
    bare([30, 30, 30]),
  ];
  let taken = 0;
  let hidden = 0;
  const result = await settle({
    code: 9,
    intervalMs: 1,
    shoot: async () => shots[Math.min(taken++, shots.length - 1)],
    hideMarkers: async () => {
      hidden = taken;
    },
  });
  assert.equal(hidden, 3);
  assert.equal(result.scene.data[0], 30);
  assert.equal(result.scene.width, 1170);
  assert.equal(result.scene.height, 1800);
  assert.equal(result.located, shots[2]);
  assert.equal(taken, 8);

  const never = async () => assert.fail('the markers were hidden before the scene was found');
  await assert.rejects(settle({ code: 9, intervalMs: 1, timeoutMs: 60, shoot: async () => shots[0], hideMarkers: never }), /the strip shows 5, not 9/);
  await assert.rejects(settle({ code: 9, intervalMs: 1, shoot: async () => screenshot({ strip: 'failed' }), hideMarkers: never }), /did not load/);
  // Markers that stay up are a failure, not a capture with magenta near the scene.
  await assert.rejects(settle({ code: 9, intervalMs: 1, timeoutMs: 80, shoot: async () => shots[2], hideMarkers: async () => {} }), /the bars are still there/);
});

test('a capture is checked against its backdrop away from the effects', () => {
  const backdrop = createImage(1170, 1800);
  for (let i = 0; i < backdrop.data.length; i += 4) backdrop.data[i] = (i / 4) % 251;
  const spec = { id: 'x', backdrop: 'photo', scheme: 'light', views: [{ x: 100, y: 200, width: 100, height: 100 }] };
  const scene = { ...backdrop, data: Uint8Array.from(backdrop.data) };
  // Change what is under the glass and near it: that is the effect's business.
  fill(scene, 300 - 60, 600 - 60, 300 + 120, 300 + 120, [9, 9, 9]);
  const same = backdropCheck(scene, backdrop, spec);
  assert.equal(same.share, 0);
  assert.equal(same.max, 0);
  assert.equal(same.pixels, 1170 * 1800 - 660 * 660);
  // A change far from the glass is the harness getting it wrong.
  fill(scene, 0, 0, 1170, 90, [9, 9, 9]);
  const off = backdropCheck(scene, backdrop, spec);
  assert.ok(off.share > 0.04 && off.max > 200);
  assert.match(backdropCheck(scene, createImage(390, 600), spec).problem, /390x600/);
  assert.equal(isBlank(createImage(20, 20)), true);
  assert.equal(isBlank(backdrop), false);
});

test('the distance to a rounded rectangle is negative inside and follows its corners', () => {
  const rect = { x: 100, y: 200, width: 200, height: 100, radii: [40, 40, 40, 40] };
  assert.ok(Math.abs(rectDistance(200, 250, rect) + 50) < 1e-9);
  assert.ok(Math.abs(rectDistance(200, 200, rect)) < 1e-9);
  assert.ok(Math.abs(rectDistance(200, 190, rect) - 10) < 1e-9);
  // The corner of the bounding box is outside the round corner by 40 * (sqrt 2 - 1).
  assert.ok(Math.abs(rectDistance(100, 200, rect) - 40 * (Math.SQRT2 - 1)) < 1e-9);
  // Radii that do not fit are scaled down together, as CSS does: a pill.
  const pill = { x: 0, y: 0, width: 100, height: 40, radii: [99, 99, 99, 99] };
  assert.ok(Math.abs(rectDistance(0, 20, pill)) < 1e-9);
  assert.ok(rectDistance(1, 1, pill) > 0);
});

test('the distance field covers every effect of a scene and nothing far from them', () => {
  const spec = {
    id: 'x',
    backdrop: 'photo',
    scheme: 'light',
    views: [{ x: 100, y: 100, width: 60, height: 60 }],
    groups: [{ spacing: 8, views: [{ x: 250, y: 400, width: 56, height: 56, radius: 28 }] }],
    progressive: [{ x: 0, y: 500, width: 390, height: 100 }],
  };
  const field = distanceField(spec, 24);
  const at = (x, y) => field[Math.floor(y * 3) * 1170 + Math.floor(x * 3)];
  assert.ok(at(130, 130) < -29 && at(130, 130) > -31);
  assert.ok(at(130, 170) > 9 && at(130, 170) < 11);
  assert.equal(at(130, 190), Infinity);
  assert.ok(at(278, 428) < -27);
  assert.ok(at(200, 550) < 0);
  assert.equal(at(20, 20), Infinity);
});

test('Display P3 samples become sRGB', () => {
  // sRGB red, green and a grey as Display P3 holds them. Eight bits of P3 do
  // not land on the sRGB value exactly: near black one step of P3 is a few of sRGB.
  const image = { width: 3, height: 1, data: Uint8Array.from([234, 51, 35, 255, 117, 251, 76, 255, 128, 128, 128, 255]) };
  displayP3ToSrgb(image);
  const near = (offset, expected) => expected.forEach((value, index) => assert.ok(Math.abs(image.data[offset + index] - value) <= 3, `${[...image.data.subarray(offset, offset + 3)]} is not ${expected}`));
  near(0, [255, 0, 0]);
  near(4, [0, 255, 0]);
  near(8, [128, 128, 128]);
});

test('a PNG round trip keeps the pixels, and its colour chunks are read', () => {
  const image = createImage(5, 4);
  fill(image, 1, 1, 3, 2, [200, 100, 50]);
  const bytes = encodePng(image);
  assert.equal(compare(decodePng(bytes), image).max, 0);
  assert.deepEqual([...crop(image, 1, 1, 1, 1).data], [200, 100, 50, 255]);
  assert.throws(() => crop(image, 3, 3, 4, 4));
  const info = pngColorInfo(bytes);
  assert.equal(isDisplayP3(info), false);
  assert.equal(isDisplayP3({ icc: 'Display P3', cicp: null }), true);
  assert.equal(isDisplayP3({ icc: null, cicp: [12, 13, 0, 1] }), true);
});

test('the dev scenes are valid, and every bundled backdrop is 1170x1800 without magenta', () => {
  const scenes = loadScenes();
  assert.ok(scenes.length >= 40);
  assert.equal(selectScenes(scenes, 'bare-*').length, BACKDROP_IDS.length);
  assert.equal(selectScenes(scenes, 'pill-clear-photo,bare-grid').length, 2);
  assert.throws(() => selectScenes(scenes, 'nothing-*'));
  // Codes differ from one scene to the next and are never the 0 of a page without one.
  const codes = scenes.map((scene, index) => sceneCode(index, scene.id));
  codes.forEach((code, index) => assert.ok(code > 0 && code < 65536 && code !== codes[index - 1]));
  assert.match(encodeSpec(scenes[0]), /^[A-Za-z0-9_-]+$/);
  for (const id of BACKDROP_IDS) {
    const image = decodePng(fs.readFileSync(path.join(BACKDROP_DIR, `${id}.png`)));
    assert.equal(image.width, 1170);
    assert.equal(image.height, 1800);
    assert.equal(findFrame(image), null);
  }
});

test('a scene scores 0 against itself and its regions get their own share of a difference', () => {
  const spec = { id: 'x', backdrop: 'photo', scheme: 'light', views: [{ x: 100, y: 200, width: 100, height: 100 }] };
  const ref = createImage(1170, 1800);
  const same = scoreScene(ref, ref, spec);
  assert.equal(same.glass, 0);
  assert.equal(same.scene, 0);

  // White instead of black everywhere inside the glass, more than 12 pt from its outline.
  const test = createImage(1170, 1800);
  fill(test, (100 + 12) * 3, (200 + 12) * 3, 76 * 3, 76 * 3, [255, 255, 255]);
  const score = scoreScene(ref, test, spec);
  assert.ok(Math.abs(score.parts.inside - 100) < 0.01);
  assert.equal(score.parts.rim, 0);
  assert.equal(score.parts.outside, 0);
  // 76x76 pt of the region around the glass, which is the glass grown by 24 pt
  // with round corners, and of the 390x600 pt scene.
  const region = 148 * 148 - (4 - Math.PI) * 24 * 24;
  assert.ok(Math.abs(score.glass - (100 * 76 * 76) / region) < 0.05);
  assert.ok(Math.abs(score.scene - (100 * 76 * 76) / (390 * 600)) < 0.01);
  assert.throws(() => scoreScene(ref, createImage(390, 600), spec), /not 1170x1800/);
});

test('folders are scored scene by scene, with the checks apart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rnblur-score-'));
  const ref = path.join(dir, 'ref');
  const out = path.join(dir, 'test');
  fs.mkdirSync(ref);
  fs.mkdirSync(out);
  const glass = { id: 'glass', backdrop: 'photo', scheme: 'light', views: [{ x: 100, y: 200, width: 100, height: 100 }] };
  const bare = { id: 'bare', backdrop: 'photo', scheme: 'light', kind: 'check' };
  const black = createImage(1170, 1800);
  const lit = createImage(1170, 1800);
  fill(lit, 300, 600, 300, 300, [255, 255, 255]);
  for (const [folder, image] of [[ref, black], [out, lit]]) {
    fs.writeFileSync(path.join(folder, 'glass.png'), encodePng(image));
    fs.writeFileSync(path.join(folder, 'glass.json'), JSON.stringify(glass));
    fs.writeFileSync(path.join(folder, 'bare.png'), encodePng(black));
    fs.writeFileSync(path.join(folder, 'bare.json'), JSON.stringify(bare));
  }
  fs.writeFileSync(path.join(ref, 'only-ref.png'), encodePng(black));
  fs.writeFileSync(path.join(ref, 'only-ref.json'), JSON.stringify({ ...bare, id: 'only-ref' }));
  const result = scoreFolders({ ref, test: out });
  assert.equal(result.mean.scenes, 1);
  assert.ok(result.mean.glass > 40);
  assert.equal(result.noiseFloor.scene, 0);
  assert.deepEqual(result.missing, ['only-ref']);
  assert.deepEqual(result.scenes.map((scene) => scene.kind).sort(), ['check', 'glass']);
  fs.rmSync(dir, { recursive: true });
});

test('the probe under the frame tells whether backdrop-filter drew', () => {
  const stripes = (blurred) => {
    const shot = screenshot();
    const frame = findFrame(shot);
    const top = frame.top + (600 + FRAME_GAP + 4 + 4 + 8) * 3;
    for (let y = top; y < top + 36; y++) {
      for (let x = frame.left + 12; x < frame.left + 300; x++) {
        const flat = blurred && x >= frame.left + 156;
        const value = flat ? 128 : Math.floor((x - frame.left) / 3) % 2 === 0 ? 0 : 255;
        const i = (y * shot.width + x) * 4;
        shot.data[i] = shot.data[i + 1] = shot.data[i + 2] = value;
      }
    }
    return drawsBackdropFilter(shot, frame);
  };
  assert.equal(stripes(true), true);
  assert.equal(stripes(false), false);
  const none = screenshot();
  assert.equal(drawsBackdropFilter(none, findFrame(none)), null);
});
