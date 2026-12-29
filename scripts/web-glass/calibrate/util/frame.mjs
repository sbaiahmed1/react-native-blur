// Finds a calibration scene in a screenshot by its magenta bars, reads the
// code strip under them and tells when the picture has stopped changing.
import {
  CODE_BITS,
  CODE_CELL_WIDTH,
  CODE_HEIGHT,
  CODE_INSET,
  FRAME_BAR,
  FRAME_GAP,
  SCALE,
  SCENE_HEIGHT,
  SCENE_WIDTH,
  effectRects,
  sleep,
} from './scenes.mjs';
import { compare, crop } from './png.mjs';

const isMagenta = (r, g, b) => r > 180 && g < 90 && b > 180;

/**
 * The scene between the two magenta bars of a screenshot, as { left, top,
 * width, height, scale } in px, or null when the bars are not in it. The bars
 * are the only long runs of magenta: their ends give the scene's sides, and
 * the scene starts a fixed gap under the upper bar and ends as far above the
 * lower one.
 */
export function findFrame(image) {
  const { width, height, data } = image;
  const runs = [];
  let longest = 0;
  for (let y = 0; y < height; y++) {
    let best = 0;
    let bestStart = 0;
    let run = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (isMagenta(data[i], data[i + 1], data[i + 2])) {
        run++;
        if (run > best) {
          best = run;
          bestStart = x - run + 1;
        }
      } else run = 0;
    }
    runs.push([bestStart, best]);
    if (best > longest) longest = best;
  }
  if (longest < SCENE_WIDTH) return null;
  // Bars: groups of rows that hold a run as long as the longest.
  const bars = [];
  for (let y = 0; y < height; y++) {
    if (runs[y][1] < longest - 2) continue;
    const last = bars[bars.length - 1];
    if (last && last.end === y - 1) last.end = y;
    else bars.push({ start: y, end: y, left: runs[y][0], length: runs[y][1] });
  }
  if (bars.length !== 2) return null;
  const [upper, lower] = bars;
  if (Math.abs(upper.left - lower.left) > 2) return null;
  const scale = longest / SCENE_WIDTH;
  const top = upper.end + 1 + FRAME_GAP * scale;
  return {
    left: upper.left,
    top,
    width: longest,
    height: lower.start - FRAME_GAP * scale - top,
    scale,
  };
}

/** Why a frame is not a scene at 3 px per pt, or null when it is one. */
export function frameProblem(frame) {
  if (!frame) return 'no magenta frame in the screenshot';
  if (frame.scale !== SCALE || frame.width !== SCENE_WIDTH * SCALE || frame.height !== SCENE_HEIGHT * SCALE || frame.top < 0) {
    return `the frame holds ${frame.width}x${frame.height} px at ${frame.scale} px per pt, not ${SCENE_WIDTH * SCALE}x${SCENE_HEIGHT * SCALE} at ${SCALE}`;
  }
  return null;
}

/**
 * What the strip under the frame shows: the code as a number, 'loading' while
 * the backdrop loads, 'failed' when it did not load, or null when the strip
 * cannot be read (covered, or cut off by the edge of the screenshot).
 */
export function readCode(image, frame) {
  const s = frame.scale;
  const y = Math.round(frame.top + (SCENE_HEIGHT + FRAME_GAP + FRAME_BAR + CODE_HEIGHT / 2) * s);
  if (y >= image.height) return null;
  let code = 0;
  let loading = 0;
  let failed = 0;
  for (let bit = 0; bit < CODE_BITS; bit++) {
    const x = Math.round(frame.left + (CODE_INSET + (bit + 0.5) * CODE_CELL_WIDTH) * s);
    const i = (y * image.width + x) * 4;
    const [r, g, b] = [image.data[i], image.data[i + 1], image.data[i + 2]];
    const high = (v) => v > 180;
    const low = (v) => v < 90;
    if (low(r) && high(g) && low(b)) code = code * 2 + 1;
    else if (low(r) && low(g) && high(b)) code *= 2;
    else if (high(r) && low(g) && low(b)) loading++;
    else if (high(r) && high(g) && low(b)) failed++;
    else return null;
  }
  if (failed === CODE_BITS) return 'failed';
  if (loading === CODE_BITS) return 'loading';
  return loading + failed === 0 ? code : null;
}

/**
 * Captures the scene with `code`, in two steps. First it takes screenshots
 * with `shoot` until the bars are found and the strip shows `code`, which
 * says where the scene is and that its backdrop has loaded. Then it calls
 * `hideMarkers`, since glass and blur take on the colour of whatever lies
 * within some 60 pt of them, and takes screenshots until the bars are gone
 * and `same` shots in a row show the same pixels where the scene was found.
 *
 * Returns { scene, located, shots, ms }: the scene cropped to its 1170x1800
 * px, and the screenshot the bars were found in. Throws when either step does
 * not finish in `timeoutMs`, with the last screenshot on the error as `shot`.
 */
export async function settle({ shoot, code, hideMarkers, timeoutMs = 20000, intervalMs = 250, same = 3 }) {
  const started = Date.now();
  let shots = 0;
  let state = 'no screenshot';
  let shot = null;
  let frame = null;
  let located = null;
  while (!frame && Date.now() - started < timeoutMs) {
    shot = await shoot();
    shots++;
    const found = findFrame(shot);
    const problem = frameProblem(found);
    if (problem) state = problem;
    else {
      const shown = readCode(shot, found);
      if (shown === 'failed') {
        throw Object.assign(new Error('the backdrop image did not load'), { shot });
      }
      if (shown === code) {
        frame = found;
        located = shot;
      } else state = shown === 'loading' ? 'the backdrop is still loading' : `the strip shows ${shown}, not ${code}`;
    }
    if (!frame) await sleep(intervalMs);
  }
  if (!frame) throw Object.assign(new Error(`not found after ${timeoutMs} ms: ${state}`), { shot });

  await hideMarkers();
  let previous = null;
  let streak = 0;
  state = 'the bars are still there';
  while (Date.now() - started < timeoutMs) {
    await sleep(intervalMs);
    shot = await shoot();
    shots++;
    // The bars must be gone, and a frame found anywhere means they are not.
    const scene = findFrame(shot) ? null : crop(shot, frame.left, frame.top, frame.width, frame.height);
    if (scene && previous && compare(previous, scene).share === 0) streak++;
    else streak = scene ? 1 : 0;
    previous = scene;
    if (streak >= same) return { scene, located, frame, shots, ms: Date.now() - started };
    if (scene) state = 'the scene kept changing';
  }
  throw Object.assign(new Error(`not settled after ${timeoutMs} ms: ${state}`), { shot });
}

/**
 * Checks a captured scene against its backdrop file: away from every effect
 * the capture must show the backdrop's own pixels. Returns the share of those
 * pixels that differ by more than 2 in a channel, their largest difference,
 * and how many there are. A blank scene, a wrong image, a scaled image or a
 * colour shift all show up here.
 */
export function backdropCheck(scene, backdrop, spec, marginPt = 60) {
  if (backdrop.width !== scene.width || backdrop.height !== scene.height) {
    return { pixels: 0, share: 1, max: 255, problem: `the backdrop is ${backdrop.width}x${backdrop.height} px, not ${scene.width}x${scene.height}` };
  }
  const rects = effectRects(spec).map((rect) => ({
    left: (rect.x - marginPt) * SCALE,
    top: (rect.y - marginPt) * SCALE,
    right: (rect.x + rect.width + marginPt) * SCALE,
    bottom: (rect.y + rect.height + marginPt) * SCALE,
  }));
  let pixels = 0;
  let differing = 0;
  let max = 0;
  for (let y = 0; y < scene.height; y++) {
    for (let x = 0; x < scene.width; x++) {
      if (rects.some((rect) => x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom)) continue;
      pixels++;
      const i = (y * scene.width + x) * 4;
      const d = Math.max(
        Math.abs(scene.data[i] - backdrop.data[i]),
        Math.abs(scene.data[i + 1] - backdrop.data[i + 1]),
        Math.abs(scene.data[i + 2] - backdrop.data[i + 2])
      );
      if (d > max) max = d;
      if (d > 2) differing++;
    }
  }
  return { pixels, share: pixels ? differing / pixels : 0, max };
}

/** True when an image is one flat colour, give or take `tolerance`. */
export function isBlank(image, tolerance = 4) {
  const { data } = image;
  for (let i = 4; i < data.length; i += 4) {
    if (
      Math.abs(data[i] - data[0]) > tolerance ||
      Math.abs(data[i + 1] - data[1]) > tolerance ||
      Math.abs(data[i + 2] - data[2]) > tolerance
    ) {
      return false;
    }
  }
  return true;
}
