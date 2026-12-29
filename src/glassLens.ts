/**
 * The optics of the web Liquid Glass lens, with no DOM in it: where each pixel
 * of a rounded rectangle of glass samples the backdrop from. The web draws it
 * as an SVG displacement map (`glassLensMap.web.ts`).
 */

/** Corner radii in CSS px, clockwise from the top left: [tl, tr, br, bl]. */
export type LensRadii = readonly [number, number, number, number];

/** The outline of one piece of glass, in CSS px. */
export interface LensShape {
  width: number;
  height: number;
  radii: LensRadii;
}

/** How the glass bends the backdrop. */
export interface LensOptics {
  /** Width in px of the rim that refracts. Further in, the glass is flat. */
  bezel: number;
  /** How far in px the outermost rim pixel samples toward the inside. */
  depth: number;
  /**
   * How much the sampling direction leans toward the centre of the shape
   * instead of straight along the edge normal, 0 to 1.
   */
  lean: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

/**
 * Corner radii as CSS draws them: non-negative, and scaled down together when
 * two of them do not fit on one side.
 */
export function fitRadii(
  width: number,
  height: number,
  radii: LensRadii
): [number, number, number, number] {
  const r = radii.map((value) =>
    Number.isFinite(value) ? Math.max(value, 0) : 0
  ) as [number, number, number, number];
  const fit = (side: number, a: number, b: number): number =>
    a + b > side && a + b > 0 ? side / (a + b) : 1;
  const f = Math.min(
    1,
    fit(width, r[0], r[1]),
    fit(width, r[3], r[2]),
    fit(height, r[0], r[3]),
    fit(height, r[1], r[2])
  );
  return [r[0] * f, r[1] * f, r[2] * f, r[3] * f];
}

/**
 * The refraction strength at `t` across the rim, from 1 at the outer edge
 * (t = 0) to 0 where the flat glass starts (t = 1): a quarter circle, the
 * profile of a rounded bevel.
 */
export function lensProfile(t: number): number {
  const u = 1 - clamp(t, 0, 1);
  return 1 - Math.sqrt(1 - u * u);
}

/** Signed distance to a rounded rectangle centred on the origin, negative inside, and the outward normal. */
export function roundedBox(
  px: number,
  py: number,
  halfWidth: number,
  halfHeight: number,
  radius: number
): [distance: number, nx: number, ny: number] {
  const qx = Math.abs(px) - (halfWidth - radius);
  const qy = Math.abs(py) - (halfHeight - radius);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  const outside = Math.hypot(ox, oy);
  const distance = outside - radius + Math.min(Math.max(qx, qy), 0);
  const sx = px < 0 ? -1 : 1;
  const sy = py < 0 ? -1 : 1;
  if (qx > 0 && qy > 0 && outside > 1e-6) {
    return [distance, (sx * ox) / outside, (sy * oy) / outside];
  }
  return qx > qy ? [distance, sx, 0] : [distance, 0, sy];
}

/**
 * Where the pixel at (x, y) of the glass samples the backdrop from, as an
 * offset in px: [0, 0] in the flat middle and outside the shape, up to `depth`
 * px toward the inside at the edge.
 */
export function lensOffset(
  x: number,
  y: number,
  shape: LensShape,
  optics: LensOptics
): [dx: number, dy: number] {
  const halfWidth = shape.width / 2;
  const halfHeight = shape.height / 2;
  const px = x - halfWidth;
  const py = y - halfHeight;
  const radii = fitRadii(shape.width, shape.height, shape.radii);
  const radius =
    px < 0 ? (py < 0 ? radii[0] : radii[3]) : py < 0 ? radii[1] : radii[2];
  const [distance] = roundedBox(px, py, halfWidth, halfHeight, radius);
  if (distance > 0 || -distance >= optics.bezel) return [0, 0];
  const strength = lensProfile(-distance / optics.bezel) * optics.depth;
  // The direction comes from a rounder outline, so a rim wider than the corner
  // radius does not show a mitre line along the diagonal.
  const smooth = Math.min(
    Math.max(radius * 1.5, optics.bezel * 1.5),
    halfWidth,
    halfHeight
  );
  let [, nx, ny] = roundedBox(px, py, halfWidth, halfHeight, smooth);
  const centre = Math.hypot(px, py);
  if (optics.lean > 0 && centre > 1e-3) {
    nx += (optics.lean * px) / centre;
    ny += (optics.lean * py) / centre;
    const length = Math.hypot(nx, ny);
    if (length > 1e-3) {
      nx /= length;
      ny /= length;
    }
  }
  return [-strength * nx, -strength * ny];
}

/** The feDisplacementMap `scale` that turns a map encoded for `depth` back into px. */
export function lensScale(depth: number): number {
  return (2 * 255 * Math.max(depth, 1e-3)) / 254;
}

/** A displacement map as RGBA bytes, `width * height * 4` of them. */
export interface LensMap {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  /** The `scale` an feDisplacementMap needs to turn the map back into px. */
  scale: number;
}

/**
 * The displacement map of `shape`: red carries the x offset and green the y
 * offset of each pixel, both as 128 + 127 * offset / depth.
 */
export function lensMap(shape: LensShape, optics: LensOptics): LensMap {
  const width = Math.max(1, Math.round(shape.width));
  const height = Math.max(1, Math.round(shape.height));
  const sized: LensShape = { ...shape, width, height };
  const data = new Uint8ClampedArray(width * height * 4);
  const depth = Math.max(optics.depth, 1e-3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [dx, dy] = lensOffset(x + 0.5, y + 0.5, sized, optics);
      const i = (y * width + x) * 4;
      data[i] = 128 + Math.round((127 * dx) / depth);
      data[i + 1] = 128 + Math.round((127 * dy) / depth);
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  return { width, height, data, scale: lensScale(depth) };
}

/** The lens of a glass type before it is fitted to a shape. */
export const GLASS_OPTICS: LensOptics = { bezel: 16, depth: 40, lean: 0.3 };

/**
 * `optics` made to fit `shape`: the rim never reaches past the middle of the
 * shape, and a pixel never samples from beyond the opposite edge.
 */
export function fitOptics(shape: LensShape, optics: LensOptics): LensOptics {
  const half = Math.min(shape.width, shape.height) / 2;
  return {
    bezel: clamp(optics.bezel, 0, half),
    depth: clamp(optics.depth, 0, Math.max(half * 2 - 1, 0)),
    lean: clamp(optics.lean, 0, 1),
  };
}

/** A stable key for a shape and its optics, for caches and filter ids. */
export function lensKey(shape: LensShape, optics: LensOptics): string {
  return [
    Math.round(shape.width),
    Math.round(shape.height),
    ...fitRadii(shape.width, shape.height, shape.radii).map(
      (r) => Math.round(r * 2) / 2
    ),
    optics.bezel,
    optics.depth,
    optics.lean,
  ].join('_');
}
