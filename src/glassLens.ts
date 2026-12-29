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

/**
 * How the glass bends the backdrop: every pixel of its rim shows what is
 * further inside the shape, so the picture along the outline is squeezed and
 * runs backwards. The numbers are fitted to UIGlassEffect on the iOS 27.3
 * simulator, where each rim pixel's source was read off a ramp behind 22
 * shapes: the model is within 0.75 px of it, root mean square.
 */
export interface LensOptics {
  /**
   * Width in px of the rim that refracts, on a shape large enough for it.
   * Further in, the glass is flat.
   */
  bezel: number;
  /** How far in px the outline of a large shape samples toward the inside. */
  depth: number;
  /** How the refraction dies out toward the inner end of the rim: the power of its fall to zero. */
  falloff: number;
  /** How steeply the refraction drops just inside the outline. 0 is no extra drop. */
  edge: number;
  /** The most of a shape's smaller side that the rim takes, 0 to 0.5. */
  bezelShare: number;
  /**
   * The smaller side in px from which a shape has the full `depth`. A shape
   * smaller than that bends less, in proportion.
   */
  fullSize: number;
  /**
   * The sampling direction is normal to an outline with rounder corners than
   * the shape has: their radii, per unit of the shape's own. A square corner
   * stays square, with a mitre along its diagonal, as on iOS.
   */
  cornerSpread: number;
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
 * The outline of a shape as the `d` of an SVG path, in a box of its width and
 * height.
 */
export function outlinePath(shape: LensShape): string {
  const { width: w, height: h } = shape;
  const [tl, tr, br, bl] = fitRadii(w, h, shape.radii);
  const n = (value: number): number => Math.round(value * 100) / 100;
  const arc = (r: number, x: number, y: number): string =>
    r > 0 ? `A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y)}` : '';
  return (
    `M${n(tl)} 0H${n(w - tr)}${arc(tr, w, tr)}V${n(h - br)}${arc(br, w - br, h)}` +
    `H${n(bl)}${arc(bl, 0, h - bl)}V${n(tl)}${arc(tl, tl, 0)}Z`
  );
}

/**
 * The refraction strength at `t` across the rim, from 1 at the outline
 * (t = 0) to 0 where the flat glass starts (t = 1). It drops fast in the
 * first px and then fades: 0.75 a nineteenth of the way in, 0.37 a quarter of
 * the way, 0.15 half way.
 */
export function lensProfile(
  t: number,
  optics: Pick<LensOptics, 'falloff' | 'edge'>
): number {
  const u = clamp(t, 0, 1);
  return Math.pow(1 - u, optics.falloff) / (1 + optics.edge * Math.sqrt(u));
}

/**
 * How far past the outline the map keeps the offset of the outline itself, in
 * px. Nothing out there is drawn: it is what a browser blends with when it
 * scales the map up to the screen's pixels, so the outermost glass pixels are
 * not bent less than the map says.
 */
export const LENS_OVERHANG = 1.5;

/**
 * How far in px a pixel samples toward the inside, `distance` px from the
 * outline (negative inside it). `optics` is already fitted to the shape.
 */
export function lensStrength(distance: number, optics: LensOptics): number {
  if (distance > LENS_OVERHANG || !(optics.bezel > 0)) return 0;
  if (-distance >= optics.bezel) return 0;
  return (
    lensProfile(Math.max(-distance, 0) / optics.bezel, optics) * optics.depth
  );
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

// Which way each corner lies from the centre: top left, top right, bottom
// right, bottom left.
const SIGN_X = [-1, 1, 1, -1] as const;
const SIGN_Y = [-1, -1, 1, 1] as const;

/**
 * Signed distance to a box with four corner radii, centred on the origin,
 * negative inside. A radius can be more than half a side, as on a tab that is
 * rounded on top only: its arc then runs past the middle of the box, so the
 * corner a point is in is not the quarter it is in. A point is in a corner
 * when it is further out than the centre of that corner's arc both ways, and
 * the distance is the largest of the bounds it meets: the four edges and the
 * arc of every corner it is in. With radii up to half a side this is the
 * distance `roundedBox` gives. A merged shape measures its views the same
 * way (`cornerDistance` in glassUnion.ts), and its map of one view alone is
 * this lens byte for byte.
 */
export function boxDistance(
  px: number,
  py: number,
  halfWidth: number,
  halfHeight: number,
  radii: readonly [number, number, number, number]
): number {
  const beyondX = Math.abs(px) - halfWidth;
  const beyondY = Math.abs(py) - halfHeight;
  let most = beyondX > beyondY ? beyondX : beyondY;
  for (let k = 0; k < 4; k++) {
    const radius = radii[k]!;
    const dx = px * SIGN_X[k]! - (halfWidth - radius);
    const dy = py * SIGN_Y[k]! - (halfHeight - radius);
    if (dx > 0 && dy > 0) {
      const away = Math.sqrt(dx * dx + dy * dy);
      if (away - radius >= most) most = away - radius;
    }
  }
  return most;
}

/**
 * Where the pixel at (x, y) of the glass samples the backdrop from, as an
 * offset in px: [0, 0] in the flat middle and away from the shape, up to
 * `depth` px toward the inside at the outline. `optics` is already fitted to
 * the shape (`fitOptics`).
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
  const distance = boxDistance(px, py, halfWidth, halfHeight, radii);
  const strength = lensStrength(distance, optics);
  if (strength === 0) return [0, 0];
  const [, nx, ny] = roundedBox(
    px,
    py,
    halfWidth,
    halfHeight,
    spreadRadius(radius, halfWidth, halfHeight, optics)
  );
  return [-strength * nx, -strength * ny];
}

/** The corner radius of the rounder outline the sampling direction is normal to. */
export function spreadRadius(
  radius: number,
  halfWidth: number,
  halfHeight: number,
  optics: Pick<LensOptics, 'cornerSpread'>
): number {
  return Math.min(radius * optics.cornerSpread, halfWidth, halfHeight);
}

/** The feDisplacementMap `scale` that turns a map encoded for `depth` back into px. */
export function lensScale(depth: number): number {
  return (2 * 255 * Math.max(depth, 1e-3)) / 254;
}

/**
 * The four bytes of a map pixel that bends nothing (128, 128, 128, 255), as
 * the one number a Uint32Array holds them in on either byte order.
 */
const NEUTRAL = new Uint32Array(
  new Uint8Array([128, 128, 128, 255]).buffer
)[0]!;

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
 * offset of each pixel, both as 128 + 127 * offset / depth. With `pad` the
 * map reaches that many px past the shape on every side, where it bends
 * nothing: for a layer that is larger than the glass it draws.
 *
 * Only the rim is worked out. The rest of the map is the value that bends
 * nothing, which on a large sheet is nearly all of it: 95% of 1400 by 850 px.
 */
export function lensMap(
  shape: LensShape,
  optics: LensOptics,
  pad = 0
): LensMap {
  const inner: LensShape = {
    ...shape,
    width: Math.max(1, Math.round(shape.width)),
    height: Math.max(1, Math.round(shape.height)),
  };
  const margin = Math.max(0, Math.round(pad));
  const width = inner.width + 2 * margin;
  const height = inner.height + 2 * margin;
  const data = new Uint8ClampedArray(width * height * 4);
  new Uint32Array(data.buffer).fill(NEUTRAL);
  const depth = Math.max(optics.depth, 1e-3);
  // The rim is at most the bezel deep along an edge, and reaches as far as a
  // corner's radius where the outline is an arc. Past the outline the lens
  // holds for `LENS_OVERHANG` px.
  const radii = fitRadii(inner.width, inner.height, inner.radii);
  const band = Math.ceil(Math.max(optics.bezel, 0)) + 1;
  const over = Math.ceil(LENS_OVERHANG) + 1;
  const [topLeft, topRight, bottomRight, bottomLeft] = radii.map(
    (radius) => Math.ceil(radius) + 1
  ) as [number, number, number, number];
  const visit = (y: number, from: number, to: number): void => {
    const first = Math.max(from + margin, 0);
    const last = Math.min(to + margin, width);
    for (let x = first; x < last; x++) {
      const [dx, dy] = lensOffset(
        x - margin + 0.5,
        y - margin + 0.5,
        inner,
        optics
      );
      const i = (y * width + x) * 4;
      data[i] = 128 + Math.round((127 * dx) / depth);
      data[i + 1] = 128 + Math.round((127 * dy) / depth);
    }
  };
  for (let y = Math.max(margin - over, 0); y < height; y++) {
    // The row in the px of the shape, from its top and from its bottom.
    const top = y - margin;
    const bottom = inner.height - 1 - top;
    if (bottom < -over) break;
    if (top < band || bottom < band) {
      visit(y, -over, inner.width + over);
      continue;
    }
    const left = Math.max(
      band,
      top < topLeft ? topLeft : 0,
      bottom < bottomLeft ? bottomLeft : 0
    );
    const right = Math.max(
      band,
      top < topRight ? topRight : 0,
      bottom < bottomRight ? bottomRight : 0
    );
    if (left + right >= inner.width) visit(y, -over, inner.width + over);
    else {
      visit(y, -over, left);
      visit(y, inner.width - right, inner.width + over);
    }
  }
  return { width, height, data, scale: lensScale(depth) };
}

/**
 * The lens of clear glass before it is fitted to a shape. On iOS a 300x180 pt
 * card samples 52 pt inside its outline a sixth of a pt in, 40 pt at 1 pt,
 * 20 pt at 5 pt, 8 pt at 10 pt and nothing from 19 pt on. A 44 pt pill bends
 * 0.48 times as much over a rim of 14.7 pt.
 */
export const GLASS_OPTICS: LensOptics = {
  bezel: 19,
  depth: 60.6,
  falloff: 1.72,
  edge: 1.49,
  bezelShare: 1 / 3,
  fullSize: 92.4,
  cornerSpread: 1.55,
};

/**
 * `optics` made to fit `shape`: a small shape has a narrower rim and bends
 * less, and no pixel samples from beyond the opposite edge.
 */
export function fitOptics(
  shape: Pick<LensShape, 'width' | 'height'>,
  optics: LensOptics
): LensOptics {
  const side = Math.max(Math.min(shape.width, shape.height), 0);
  const share = clamp(optics.bezelShare, 0, 0.5);
  const scale = optics.fullSize > 0 ? Math.min(side / optics.fullSize, 1) : 1;
  return {
    ...optics,
    bezel: clamp(optics.bezel, 0, side * share),
    depth: clamp(optics.depth * scale, 0, Math.max(side - 1, 0)),
  };
}

/** A stable key for a shape and its optics, for caches and filter ids. */
export function lensKey(shape: LensShape, optics: LensOptics, pad = 0): string {
  return [
    Math.max(0, Math.round(pad)),
    Math.round(shape.width),
    Math.round(shape.height),
    ...fitRadii(shape.width, shape.height, shape.radii).map(
      (r) => Math.round(r * 2) / 2
    ),
    optics.bezel,
    optics.depth,
    optics.falloff,
    optics.edge,
    optics.cornerSpread,
  ]
    .map((value) => Math.round(value * 1000) / 1000)
    .join('_');
}
