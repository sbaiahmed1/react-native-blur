// Where a scene's effects are, per pixel: the signed distance in pt to the
// nearest glass or progressive blur outline, from the scene's spec.
import { SCALE, SCENE_HEIGHT, SCENE_WIDTH, effectRects } from './scenes.mjs';

/** Corner radii as CSS and UIKit draw them: scaled down together when two do not fit on a side. */
function fitRadii(width, height, radii) {
  const r = radii.map((value) => Math.max(value || 0, 0));
  const fit = (side, a, b) => (a + b > side && a + b > 0 ? side / (a + b) : 1);
  const k = Math.min(1, fit(width, r[0], r[1]), fit(width, r[3], r[2]), fit(height, r[0], r[3]), fit(height, r[1], r[2]));
  return r.map((value) => value * k);
}

/** Signed distance in pt from (x, y) to a rounded rectangle's outline, negative inside. */
export function rectDistance(x, y, rect) {
  const halfWidth = rect.width / 2;
  const halfHeight = rect.height / 2;
  const px = x - (rect.x + halfWidth);
  const py = y - (rect.y + halfHeight);
  const radii = rect.fitted ?? fitRadii(rect.width, rect.height, rect.radii);
  const radius = px < 0 ? (py < 0 ? radii[0] : radii[3]) : py < 0 ? radii[1] : radii[2];
  const qx = Math.abs(px) - (halfWidth - radius);
  const qy = Math.abs(py) - (halfHeight - radius);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

/**
 * The distance in pt from every pixel of a 1170x1800 capture to the nearest
 * effect outline of `spec`, negative inside an effect. Pixels further than
 * `reach` pt outside every effect hold Infinity.
 */
export function distanceField(spec, reach = 24) {
  const width = SCENE_WIDTH * SCALE;
  const height = SCENE_HEIGHT * SCALE;
  const field = new Float32Array(width * height).fill(Infinity);
  for (const rect of effectRects(spec)) {
    const fitted = { ...rect, fitted: fitRadii(rect.width, rect.height, rect.radii) };
    const left = Math.max(0, Math.floor((rect.x - reach) * SCALE));
    const right = Math.min(width, Math.ceil((rect.x + rect.width + reach) * SCALE));
    const top = Math.max(0, Math.floor((rect.y - reach) * SCALE));
    const bottom = Math.min(height, Math.ceil((rect.y + rect.height + reach) * SCALE));
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const d = rectDistance((x + 0.5) / SCALE, (y + 0.5) / SCALE, fitted);
        const i = y * width + x;
        if (d <= reach && d < field[i]) field[i] = d;
      }
    }
  }
  return field;
}
