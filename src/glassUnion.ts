/**
 * Several pieces of glass drawn as one shape, with no DOM in it. The pieces of
 * a LiquidGlassContainer that come close flow together: their outlines are
 * joined by a smooth minimum of their signed distances, and the displacement
 * map, the outline mask, the rim light and the shadow are all read from that
 * one distance field.
 */
import {
  fitOptics,
  fitRadii,
  lensProfile,
  lensScale,
  roundedBox,
} from './glassLens';
import type { LensMap, LensOptics, LensRadii } from './glassLens';

/**
 * The smoothing radius of the merge per unit of the container's `spacing`.
 * With 1, two pieces start to lean toward each other when the gap between
 * them falls under `spacing`, and the bridge between two flat edges closes at
 * half of it. A guess: Apple does not publish the maths of
 * UIGlassContainerEffect, and it is not fitted to iOS captures yet.
 */
export const MERGE_SMOOTHING = 1;

/** A colour as red, green and blue from 0 to 255 and alpha from 0 to 1. */
export type UnionColor = readonly [
  red: number,
  green: number,
  blue: number,
  alpha: number,
];

/** One piece of glass in a group: a rounded rectangle placed in the group's space, in CSS px. */
export interface UnionPiece {
  x: number;
  y: number;
  width: number;
  height: number;
  radii: LensRadii;
  /** The lens of the piece's glass type, before it is fitted to the piece. */
  optics: LensOptics;
  /** The piece's tint with its strength as the alpha, or null for none. */
  tint?: UnionColor | null;
}

/** A rectangle in the group's space, in CSS px. */
export interface UnionBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The smooth minimum of two distances: the smaller one, lowered where the two
 * are within `k` of each other so the outlines join in a fillet. Also returns
 * how much of the result belongs to `b`, from 0 to 1. With `k` 0 it is the
 * plain minimum.
 */
export function smoothMin(
  a: number,
  b: number,
  k: number
): [distance: number, blend: number] {
  if (!(k > 0)) return a <= b ? [a, 0] : [b, 1];
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  const m = h * h * 0.5;
  const s = m * k * 0.5;
  return a <= b ? [a - s, m] : [b - s, 1 - m];
}

/** The gap between two pieces' boxes in px: negative when they overlap, 0 when they touch. */
function boxGap(a: UnionPiece, b: UnionPiece): number {
  const dx = Math.max(a.x - (b.x + b.width), b.x - (a.x + a.width));
  const dy = Math.max(a.y - (b.y + b.height), b.y - (a.y + a.height));
  if (dx > 0 && dy > 0) return Math.hypot(dx, dy);
  return Math.max(dx, dy);
}

/**
 * Sorts pieces into the groups that draw as one shape: two pieces are in the
 * same group when their boxes touch or are closer than `reach`, directly or
 * through other pieces. Returns the indices of each group, in order.
 */
export function clusterPieces(
  pieces: readonly UnionPiece[],
  reach: number
): number[][] {
  const parent = pieces.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root]!;
    while (parent[index] !== root) {
      const next = parent[index]!;
      parent[index] = root;
      index = next;
    }
    return root;
  };
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const gap = boxGap(pieces[i]!, pieces[j]!);
      if (gap <= 0 || gap < reach) parent[find(j)] = find(i);
    }
  }
  const groups = new Map<number, number[]>();
  pieces.forEach((_, index) => {
    const root = find(index);
    const group = groups.get(root);
    if (group) group.push(index);
    else groups.set(root, [index]);
  });
  return [...groups.values()];
}

/**
 * The box the merged glass is drawn in: every piece, plus the room a fillet
 * can take outside them (two flat edges side by side bulge by up to a quarter
 * of `smoothing`), on whole px.
 */
export function unionExtent(
  pieces: readonly UnionPiece[],
  smoothing: number
): UnionBox {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const piece of pieces) {
    left = Math.min(left, piece.x);
    top = Math.min(top, piece.y);
    right = Math.max(right, piece.x + piece.width);
    bottom = Math.max(bottom, piece.y + piece.height);
  }
  if (!(right > left) || !(bottom > top)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const pad = smoothing > 0 ? Math.ceil(smoothing / 4) : 0;
  const x = Math.floor(left) - pad;
  const y = Math.floor(top) - pad;
  return {
    x,
    y,
    width: Math.ceil(right) + pad - x,
    height: Math.ceil(bottom) + pad - y,
  };
}

/** `box` grown by `margin` px on every side, then out to whole multiples of `cell` px. */
export function growBox(box: UnionBox, margin: number, cell = 1): UnionBox {
  const x = Math.floor((box.x - margin) / cell) * cell;
  const y = Math.floor((box.y - margin) / cell) * cell;
  return {
    x,
    y,
    width: Math.ceil((box.x + box.width + margin - x) / cell) * cell,
    height: Math.ceil((box.y + box.height + margin - y) / cell) * cell,
  };
}

/** The merged shape of a group of pieces, sampled on a grid. */
export interface UnionField {
  /** What the grid covers. */
  box: UnionBox;
  /** The size of one cell in px. Values are taken at the centre of each cell. */
  cell: number;
  columns: number;
  rows: number;
  /** Signed distance to the merged outline in px, negative inside. */
  distance: Float32Array;
  /** Where each cell samples the backdrop from, as an offset in px. */
  offsetX: Float32Array;
  offsetY: Float32Array;
  /** The tint of each cell as premultiplied red, green, blue (0 to 255) and alpha (0 to 1), or null when no piece has one. */
  tint: Float32Array | null;
  /** The largest offset any cell can have, in px. */
  depth: number;
}

/** A piece with everything the field loop needs worked out once. */
interface Prepared {
  cx: number;
  cy: number;
  halfWidth: number;
  halfHeight: number;
  radii: [number, number, number, number];
  /** The radius of the rounder outline the lens direction is read from, per corner. */
  smooth: [number, number, number, number];
  bezel: number;
  depth: number;
  lean: number;
  tint: UnionColor | null;
}

function prepare(piece: UnionPiece): Prepared {
  const shape = {
    width: piece.width,
    height: piece.height,
    radii: piece.radii,
  };
  const optics = fitOptics(shape, piece.optics);
  const halfWidth = piece.width / 2;
  const halfHeight = piece.height / 2;
  const radii = fitRadii(piece.width, piece.height, piece.radii);
  const tint = piece.tint && piece.tint[3] > 0 ? piece.tint : null;
  return {
    cx: piece.x + halfWidth,
    cy: piece.y + halfHeight,
    halfWidth,
    halfHeight,
    radii,
    // As lensOffset does for one piece: a rounder outline for the direction.
    smooth: radii.map((radius) =>
      Math.min(
        Math.max(radius * 1.5, optics.bezel * 1.5),
        halfWidth,
        halfHeight
      )
    ) as [number, number, number, number],
    bezel: optics.bezel,
    depth: optics.depth,
    lean: optics.lean,
    tint,
  };
}

/**
 * The furthest any pixel of the merged glass samples from, in px: the depth of
 * the deepest piece's lens. A group's displacement map is encoded for it.
 */
export function unionDepth(pieces: readonly UnionPiece[]): number {
  let depth = 1e-3;
  for (const piece of pieces) {
    depth = Math.max(depth, fitOptics(piece, piece.optics).depth);
  }
  return depth;
}

/** The corner of a piece the point (px, py), measured from its centre, belongs to. */
const corner = (px: number, py: number): 0 | 1 | 2 | 3 =>
  px < 0 ? (py < 0 ? 0 : 3) : py < 0 ? 1 : 2;

/** The signed distance of `roundedBox` in glassLens, without its normal. */
function boxDistance(
  px: number,
  py: number,
  halfWidth: number,
  halfHeight: number,
  radius: number
): number {
  const qx = Math.abs(px) - (halfWidth - radius);
  const qy = Math.abs(py) - (halfHeight - radius);
  const ox = qx > 0 ? qx : 0;
  const oy = qy > 0 ? qy : 0;
  const inner = qx > qy ? qx : qy;
  return Math.sqrt(ox * ox + oy * oy) - radius + (inner < 0 ? inner : 0);
}

/**
 * The merged shape of `pieces` over `box`, one sample per `cell` px. `box`
 * must be on whole multiples of `cell`.
 *
 * The distance is the smooth minimum of the pieces' own distances, with
 * `smoothing` as its radius. The lens of each cell is the lens of one piece
 * (`lensOffset`), with the merged distance across the rim and the pieces'
 * directions, rim widths and depths mixed by their share of the smooth
 * minimum, so one piece alone bends the backdrop exactly as it does outside a
 * group.
 *
 * With `lens` false only the distance is worked out, which is all a shadow
 * needs: the offsets are empty and there is no tint.
 */
export function unionField(
  pieces: readonly UnionPiece[],
  smoothing: number,
  box: UnionBox,
  cell = 1,
  lens = true
): UnionField {
  const columns = Math.max(1, Math.round(box.width / cell));
  const rows = Math.max(1, Math.round(box.height / cell));
  const size = columns * rows;
  const distance = new Float32Array(size);
  const offsetX = new Float32Array(lens ? size : 0);
  const offsetY = new Float32Array(lens ? size : 0);
  const prepared = pieces.map(prepare);
  const count = prepared.length;
  const tinted = lens && prepared.some((piece) => piece.tint !== null);
  const tint = tinted ? new Float32Array(size * 4) : null;
  const k = smoothing > 0 ? smoothing : 0;
  const depth = unionDepth(pieces);
  let rim = 0;
  for (const piece of prepared) rim = Math.max(rim, piece.bezel);
  const own = new Float64Array(count);
  const share = new Float64Array(count);

  for (let row = 0; row < rows; row++) {
    const y = box.y + (row + 0.5) * cell;
    for (let column = 0; column < columns; column++) {
      const x = box.x + (column + 0.5) * cell;
      const index = row * columns + column;
      if (count === 0) {
        distance[index] = Infinity;
        continue;
      }
      let merged = 0;
      for (let n = 0; n < count; n++) {
        const piece = prepared[n]!;
        const px = x - piece.cx;
        const py = y - piece.cy;
        if (n > 0) {
          // A piece is never nearer than its box. One this far away cannot
          // change the result, so its exact distance is not needed.
          const least = Math.max(
            Math.abs(px) - piece.halfWidth,
            Math.abs(py) - piece.halfHeight
          );
          if (least >= merged + k) {
            own[n] = least;
            continue;
          }
        }
        const d = boxDistance(
          px,
          py,
          piece.halfWidth,
          piece.halfHeight,
          piece.radii[corner(px, py)]
        );
        own[n] = d;
        if (n === 0) merged = d;
        else if (k > 0) {
          const h = Math.max(k - Math.abs(merged - d), 0) / k;
          merged = Math.min(merged, d) - h * h * k * 0.25;
        } else if (d < merged) merged = d;
      }
      distance[index] = merged;
      if (!lens) continue;
      const bends = merged <= 0 && -merged < rim;
      const coloured = tint !== null && merged < 2 * cell;
      if (!bends && !coloured) continue;

      // The same fold again, now keeping each piece's share of the result.
      share[0] = 1;
      let folded = own[0]!;
      for (let n = 1; n < count; n++) {
        const d = own[n]!;
        let blend: number;
        if (k > 0) {
          const h = Math.max(k - Math.abs(folded - d), 0) / k;
          const m = h * h * 0.5;
          blend = folded <= d ? m : 1 - m;
          folded = Math.min(folded, d) - m * k * 0.5;
        } else if (d < folded) {
          blend = 1;
          folded = d;
        } else blend = 0;
        share[n] = blend;
        if (blend > 0) for (let m = 0; m < n; m++) share[m]! *= 1 - blend;
      }

      if (coloured) {
        let red = 0;
        let green = 0;
        let blue = 0;
        let alpha = 0;
        for (let n = 0; n < count; n++) {
          const colour = prepared[n]!.tint;
          const weight = share[n]!;
          if (!colour || weight <= 0) continue;
          const a = colour[3] * weight;
          red += colour[0] * a;
          green += colour[1] * a;
          blue += colour[2] * a;
          alpha += a;
        }
        tint![index * 4] = red;
        tint![index * 4 + 1] = green;
        tint![index * 4 + 2] = blue;
        tint![index * 4 + 3] = alpha;
      }

      if (!bends) continue;
      let bezel = 0;
      let reach = 0;
      let nx = 0;
      let ny = 0;
      for (let n = 0; n < count; n++) {
        const weight = share[n]!;
        if (weight <= 0) continue;
        const piece = prepared[n]!;
        bezel += weight * piece.bezel;
        reach += weight * piece.depth;
        const px = x - piece.cx;
        const py = y - piece.cy;
        let [, dx, dy] = roundedBox(
          px,
          py,
          piece.halfWidth,
          piece.halfHeight,
          piece.smooth[corner(px, py)]
        );
        const centre = Math.hypot(px, py);
        if (piece.lean > 0 && centre > 1e-3) {
          dx += (piece.lean * px) / centre;
          dy += (piece.lean * py) / centre;
          const length = Math.hypot(dx, dy);
          if (length > 1e-3) {
            dx /= length;
            dy /= length;
          }
        }
        nx += weight * dx;
        ny += weight * dy;
      }
      if (!(bezel > 0) || -merged >= bezel) continue;
      // Where two pieces pull opposite ways the mixed direction is short, so
      // the lens fades out along the middle of a bridge instead of flipping.
      const strength = lensProfile(-merged / bezel) * reach;
      offsetX[index] = -strength * nx;
      offsetY[index] = -strength * ny;
    }
  }
  return {
    box,
    cell,
    columns,
    rows,
    distance,
    offsetX,
    offsetY,
    tint,
    depth,
  };
}

/**
 * The displacement map of `box`, encoded as `lensMap` encodes one piece: one
 * pixel per cell, red for the x offset and green for the y offset. `box` must
 * be on whole cells. Where it reaches past the field the map bends nothing.
 */
export function unionMap(field: UnionField, box: UnionBox): LensMap {
  const { cell, columns, rows, offsetX, offsetY, depth } = field;
  const width = Math.max(1, Math.round(box.width / cell));
  const height = Math.max(1, Math.round(box.height / cell));
  const left = Math.round((box.x - field.box.x) / cell);
  const top = Math.round((box.y - field.box.y) / cell);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = y + top;
    for (let x = 0; x < width; x++) {
      const column = x + left;
      const i = (y * width + x) * 4;
      let dx = 0;
      let dy = 0;
      if (row >= 0 && row < rows && column >= 0 && column < columns) {
        dx = offsetX[row * columns + column]!;
        dy = offsetY[row * columns + column]!;
      }
      data[i] = 128 + Math.round((127 * dx) / depth);
      data[i + 1] = 128 + Math.round((127 * dy) / depth);
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  return { width, height, data, scale: lensScale(depth) };
}

/** An image as RGBA bytes with straight alpha, `width * height * 4` of them. */
export interface UnionImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** Reads `field.distance` at any point of the group's space, between the cell centres. */
function distanceAt(field: UnionField): (x: number, y: number) => number {
  const { distance, columns, rows, cell } = field;
  const left = field.box.x;
  const top = field.box.y;
  const lastColumn = columns - 1;
  const lastRow = rows - 1;
  return (x, y) => {
    let u = (x - left) / cell - 0.5;
    let v = (y - top) / cell - 0.5;
    u = u < 0 ? 0 : u > lastColumn ? lastColumn : u;
    v = v < 0 ? 0 : v > lastRow ? lastRow : v;
    const column = Math.min(Math.floor(u), Math.max(lastColumn - 1, 0));
    const row = Math.min(Math.floor(v), Math.max(lastRow - 1, 0));
    const fu = u - column;
    const fv = v - row;
    const a = row * columns + column;
    const b = lastColumn > 0 ? a + 1 : a;
    const c = lastRow > 0 ? a + columns : a;
    const d = lastRow > 0 ? b + columns : b;
    const upper = distance[a]! + (distance[b]! - distance[a]!) * fu;
    const lower = distance[c]! + (distance[d]! - distance[c]!) * fu;
    return upper + (lower - upper) * fv;
  };
}

/** The distance of a field drawn out finer: `ratio` samples per px over a box, with a border of `pad` samples around it. */
interface Fine {
  width: number;
  height: number;
  pad: number;
  data: Float32Array;
}

function fineDistance(
  field: UnionField,
  box: UnionBox,
  ratio: number,
  padding: number
): Fine {
  const { distance, columns, rows, cell } = field;
  const pad = Math.ceil(padding * ratio);
  const width = Math.max(1, Math.round(box.width * ratio)) + 2 * pad;
  const height = Math.max(1, Math.round(box.height * ratio)) + 2 * pad;
  const data = new Float32Array(width * height);
  // Where each sample falls between the cell centres, worked out once per
  // column and once per row.
  const place = (
    count: number,
    start: number,
    origin: number,
    last: number
  ): [Int32Array, Float32Array] => {
    const at = new Int32Array(count);
    const mix = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      let u = (start + (i - pad + 0.5) / ratio - origin) / cell - 0.5;
      u = u < 0 ? 0 : u > last ? last : u;
      const whole = Math.min(Math.floor(u), Math.max(last - 1, 0));
      at[i] = whole;
      mix[i] = u - whole;
    }
    return [at, mix];
  };
  const [columnAt, columnMix] = place(width, box.x, field.box.x, columns - 1);
  const [rowAt, rowMix] = place(height, box.y, field.box.y, rows - 1);
  const right = columns > 1 ? 1 : 0;
  const down = rows > 1 ? columns : 0;
  for (let y = 0; y < height; y++) {
    const upper = rowAt[y]! * columns;
    const lower = upper + down;
    const fv = rowMix[y]!;
    const line = y * width;
    for (let x = 0; x < width; x++) {
      const column = columnAt[x]!;
      const fu = columnMix[x]!;
      const a = distance[upper + column]!;
      const c = distance[lower + column]!;
      const top = a + (distance[upper + column + right]! - a) * fu;
      const bottom = c + (distance[lower + column + right]! - c) * fu;
      data[line + x] = top + (bottom - top) * fv;
    }
  }
  return { width, height, pad, data };
}

/**
 * The outline of the merged shape inside `box` as an alpha mask, `ratio`
 * pixels per px, with the edge antialiased.
 */
export function unionMask(
  field: UnionField,
  box: UnionBox,
  ratio: number
): UnionImage {
  const fine = fineDistance(field, box, ratio, 0);
  const { width, height } = fine;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < fine.data.length; i++) {
    const cover = 0.5 - fine.data[i]! * ratio;
    if (cover > 0) data[i * 4 + 3] = cover >= 1 ? 255 : 255 * cover;
  }
  return { width, height, data };
}

/** One CSS box shadow, as written. */
export interface CssShadow {
  inset: boolean;
  x: number;
  y: number;
  blur: number;
  spread: number;
  /** The colour as CSS wrote it. */
  color: string;
}

/**
 * Reads a CSS `box-shadow` value with lengths in px, such as the rim light and
 * the shadow of a glass look. Entries it cannot read are left out.
 */
export function parseShadows(css: string): CssShadow[] {
  const shadows: CssShadow[] = [];
  let depth = 0;
  let start = 0;
  const entries: string[] = [];
  for (let i = 0; i <= css.length; i++) {
    const char = css[i];
    if (char === '(') depth++;
    else if (char === ')') depth--;
    else if (i === css.length || (char === ',' && depth === 0)) {
      entries.push(css.slice(start, i));
      start = i + 1;
    }
  }
  for (const entry of entries) {
    const tokens = entry.match(/[a-z-]+\([^)]*\)|[^\s]+/gi) ?? [];
    const lengths: number[] = [];
    const colour: string[] = [];
    let inset = false;
    for (const token of tokens) {
      if (token.toLowerCase() === 'inset') inset = true;
      else if (/^[-+]?(\d+\.?\d*|\.\d+)(px)?$/i.test(token)) {
        lengths.push(Number.parseFloat(token));
      } else colour.push(token);
    }
    if (lengths.length < 2 || colour.length !== 1) continue;
    shadows.push({
      inset,
      x: lengths[0]!,
      y: lengths[1]!,
      blur: Math.max(lengths[2] ?? 0, 0),
      spread: lengths[3] ?? 0,
      color: colour[0]!,
    });
  }
  return shadows;
}

/** Reads `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()` and `rgba()`. Null for anything else. */
export function parseColor(css: string): UnionColor | null {
  const value = css.trim().toLowerCase();
  if (value === 'transparent') return [0, 0, 0, 0];
  const hex = /^#([0-9a-f]{3,8})$/.exec(value)?.[1];
  if (hex && [3, 4, 6, 8].includes(hex.length)) {
    const wide =
      hex.length <= 4
        ? hex
            .split('')
            .map((digit) => digit + digit)
            .join('')
        : hex;
    const part = (at: number) => Number.parseInt(wide.slice(at, at + 2), 16);
    return [part(0), part(2), part(4), wide.length === 8 ? part(6) / 255 : 1];
  }
  const call = /^rgba?\(([^)]*)\)$/.exec(value)?.[1];
  if (call === undefined) return null;
  const parts = call.split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.length > 4) return null;
  const channel = (text: string): number =>
    text.endsWith('%')
      ? (Number.parseFloat(text) / 100) * 255
      : Number.parseFloat(text);
  const alphaText = parts[3];
  const alpha =
    alphaText === undefined
      ? 1
      : alphaText.endsWith('%')
        ? Number.parseFloat(alphaText) / 100
        : Number.parseFloat(alphaText);
  const colour: UnionColor = [
    channel(parts[0]!),
    channel(parts[1]!),
    channel(parts[2]!),
    alpha,
  ];
  return colour.every((part) => Number.isFinite(part)) ? colour : null;
}

/** A box shadow ready to draw: its lengths in px and its colour as numbers. */
export interface UnionShadow {
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: UnionColor;
}

/** How far outside a shape its shadows can still be seen, in px. */
export function shadowReach(shadows: readonly UnionShadow[]): number {
  let reach = 0;
  for (const shadow of shadows) {
    reach = Math.max(
      reach,
      Math.max(Math.abs(shadow.x), Math.abs(shadow.y)) +
        1.25 * shadow.blur +
        Math.max(shadow.spread, 0)
    );
  }
  return Math.ceil(reach);
}

/** The furthest any of the shadows is moved along one axis, in px. */
export function shadowShift(shadows: readonly UnionShadow[]): number {
  let shift = 0;
  for (const shadow of shadows) {
    shift = Math.max(shift, Math.abs(shadow.x), Math.abs(shadow.y));
  }
  return shift;
}

// The Gaussian a CSS shadow is blurred with, summed up: how much of it lies
// below t standard deviations, for t from -4 to 4.
const CDF_STEPS = 2048;
const CDF_RANGE = 4;
let cdf: Float32Array | null = null;

function cdfTable(): Float32Array {
  if (cdf) return cdf;
  cdf = new Float32Array(CDF_STEPS + 1);
  for (let i = 0; i <= CDF_STEPS; i++) {
    const t = ((i / CDF_STEPS) * 2 - 1) * CDF_RANGE;
    // Abramowitz and Stegun 7.1.26, good to 1.5e-7.
    const z = Math.abs(t) / Math.SQRT2;
    const u = 1 / (1 + 0.3275911 * z);
    const erf =
      1 -
      ((((1.061405429 * u - 1.453152027) * u + 1.421413741) * u - 0.284496736) *
        u +
        0.254829592) *
        u *
        Math.exp(-z * z);
    cdf[i] = t < 0 ? (1 - erf) / 2 : (1 + erf) / 2;
  }
  return cdf;
}

/** A shadow with what the drawing loop needs worked out once. */
interface Lit {
  x: number;
  y: number;
  spread: number;
  sigma: number;
  red: number;
  green: number;
  blue: number;
  alpha: number;
  /** How far from the edge the shadow can still be seen. */
  reach: number;
}

function lit(shadows: readonly UnionShadow[], ratio: number): Lit[] {
  // One pixel of antialiasing, as the standard deviation of a pixel-wide box.
  const edge = 0.289 / ratio;
  return shadows
    .filter((shadow) => shadow.color[3] > 0)
    .map((shadow) => {
      const sigma = Math.hypot(shadow.blur / 2, edge);
      return {
        x: shadow.x,
        y: shadow.y,
        spread: shadow.spread,
        sigma,
        red: shadow.color[0],
        green: shadow.color[1],
        blue: shadow.color[2],
        alpha: shadow.color[3],
        reach:
          Math.hypot(shadow.x, shadow.y) + 3 * sigma + Math.abs(shadow.spread),
      };
    });
}

/** How much of a shadow's Gaussian lies below `distance`, from 0 to 1. */
function coverage(): (distance: number, sigma: number) => number {
  const table = cdfTable();
  const toIndex = CDF_STEPS / (2 * CDF_RANGE);
  return (distance, sigma) => {
    const t = distance / sigma;
    if (t <= -CDF_RANGE) return 0;
    if (t >= CDF_RANGE) return 1;
    return table[Math.floor((t + CDF_RANGE) * toIndex + 0.5)]!;
  };
}

/**
 * What is drawn over the merged glass inside `box`, at `ratio` pixels per px:
 * the pieces' tints, and over them the rim light, both ending at the outline.
 *
 * `rim` holds inset box shadows, drawn as CSS draws them on a rounded
 * rectangle, the first one on top, but along the merged outline: a shadow of
 * blur `b` is the outline moved by the shadow's offset and shrunk by its
 * spread, softened by a Gaussian of deviation `b / 2`.
 *
 * The field should reach `shadowShift(rim)` + 2 px past `box`, so a light
 * moved off the edge of the box still reads the true distance.
 */
export function unionLight(
  field: UnionField,
  box: UnionBox,
  ratio: number,
  rim: readonly UnionShadow[]
): UnionImage {
  const lights = lit(rim, ratio);
  const innerReach = lights.reduce((reach, l) => Math.max(reach, l.reach), 0);
  const fine = fineDistance(field, box, ratio, Math.ceil(shadowShift(rim)) + 1);
  const width = fine.width - 2 * fine.pad;
  const height = fine.height - 2 * fine.pad;
  const data = new Uint8ClampedArray(width * height * 4);
  const cover = coverage();
  const { tint, columns, rows, cell } = field;
  // Each light reads the distance at the pixel its offset points back to.
  const moves = lights.map((l) => {
    const dx = -l.x * ratio;
    const dy = -l.y * ratio;
    const x = Math.floor(dx);
    const y = Math.floor(dy);
    return { step: y * fine.width + x, fx: dx - x, fy: dy - y };
  });

  for (let y = 0; y < height; y++) {
    const line = (y + fine.pad) * fine.width + fine.pad;
    for (let x = 0; x < width; x++) {
      const at = line + x;
      const d = fine.data[at]!;
      if (d * ratio >= 0.5) continue;
      if (d <= -innerReach && !tint) continue;
      const inside = Math.min(0.5 - d * ratio, 1);
      let red = 0;
      let green = 0;
      let blue = 0;
      let alpha = 0;
      if (tint) {
        const column = Math.min(
          Math.max(
            Math.floor((box.x + (x + 0.5) / ratio - field.box.x) / cell),
            0
          ),
          columns - 1
        );
        const row = Math.min(
          Math.max(
            Math.floor((box.y + (y + 0.5) / ratio - field.box.y) / cell),
            0
          ),
          rows - 1
        );
        const from = (row * columns + column) * 4;
        red = tint[from]!;
        green = tint[from + 1]!;
        blue = tint[from + 2]!;
        alpha = tint[from + 3]!;
      }
      for (let n = lights.length - 1; n >= 0; n--) {
        const l = lights[n]!;
        if (d <= -l.reach) continue;
        const move = moves[n]!;
        const base = at + move.step;
        let moved = fine.data[base]!;
        if (move.fx > 0 || move.fy > 0) {
          const next = fine.data[base + 1]!;
          const upper = moved + (next - moved) * move.fx;
          const below = fine.data[base + fine.width]!;
          const lower =
            below + (fine.data[base + fine.width + 1]! - below) * move.fx;
          moved = upper + (lower - upper) * move.fy;
        }
        const shine = l.alpha * cover(moved + l.spread, l.sigma);
        if (shine <= 0) continue;
        red = l.red * shine + red * (1 - shine);
        green = l.green * shine + green * (1 - shine);
        blue = l.blue * shine + blue * (1 - shine);
        alpha = shine + alpha * (1 - shine);
      }
      if (alpha <= 0) continue;
      const i = (y * width + x) * 4;
      data[i] = red / alpha;
      data[i + 1] = green / alpha;
      data[i + 2] = blue / alpha;
      data[i + 3] = 255 * alpha * inside;
    }
  }
  return { width, height, data };
}

/**
 * The shadow the merged glass casts, over `box`, one pixel per cell of the
 * field. `shadows` holds outer box shadows, drawn as CSS draws them, the first
 * one on top, but around the merged outline.
 *
 * The image does not stop at the outline: what draws it must hide the part
 * under the glass, as CSS does for a box shadow, with the outline mask.
 */
export function unionShadow(
  field: UnionField,
  box: UnionBox,
  shadows: readonly UnionShadow[]
): UnionImage {
  const { distance, columns, rows, cell } = field;
  const width = Math.max(1, Math.round(box.width / cell));
  const height = Math.max(1, Math.round(box.height / cell));
  const left = Math.round((box.x - field.box.x) / cell);
  const top = Math.round((box.y - field.box.y) / cell);
  const data = new Uint8ClampedArray(width * height * 4);
  const shades = lit(shadows, 1 / cell);
  if (shades.length === 0) return { width, height, data };
  const outerReach = shades.reduce((reach, l) => Math.max(reach, l.reach), 0);
  const cover = coverage();
  const at = distanceAt(field);
  // A shadow moved by whole cells reads the grid directly.
  const moves = shades.map((l) => {
    const dx = l.x / cell;
    const dy = l.y / cell;
    return Number.isInteger(dx) && Number.isInteger(dy) ? { dx, dy } : null;
  });

  for (let y = 0; y < height; y++) {
    const row = y + top;
    for (let x = 0; x < width; x++) {
      const column = x + left;
      const d = distance[row * columns + column]!;
      // Far outside there is no shadow left, and inside the mask hides it.
      if (d >= outerReach || d < -2 * cell) continue;
      let red = 0;
      let green = 0;
      let blue = 0;
      let alpha = 0;
      for (let n = shades.length - 1; n >= 0; n--) {
        const l = shades[n]!;
        const move = moves[n];
        let moved: number;
        if (move) {
          const fromColumn = Math.min(
            Math.max(column - move.dx, 0),
            columns - 1
          );
          const fromRow = Math.min(Math.max(row - move.dy, 0), rows - 1);
          moved = distance[fromRow * columns + fromColumn]!;
        } else {
          moved = at(
            field.box.x + (column + 0.5) * cell - l.x,
            field.box.y + (row + 0.5) * cell - l.y
          );
        }
        const shade = l.alpha * cover(l.spread - moved, l.sigma);
        if (shade <= 0) continue;
        red = l.red * shade + red * (1 - shade);
        green = l.green * shade + green * (1 - shade);
        blue = l.blue * shade + blue * (1 - shade);
        alpha = shade + alpha * (1 - shade);
      }
      if (alpha <= 0) continue;
      const i = (y * width + x) * 4;
      data[i] = red / alpha;
      data[i + 1] = green / alpha;
      data[i + 2] = blue / alpha;
      data[i + 3] = 255 * alpha;
    }
  }
  return { width, height, data };
}

/** A short stable key for a list of numbers and strings, for caches and filter ids. */
export function unionKey(parts: ReadonlyArray<number | string>): string {
  const text = parts
    .map((part) =>
      typeof part === 'number' ? String(Math.round(part * 100) / 100) : part
    )
    .join('_');
  // Two rolling hashes, each modulo a prime just under 2^32.
  let a = 7;
  let b = 13;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = (a * 131 + code) % 4294967291;
    b = (b * 137 + code) % 4294967279;
  }
  return a.toString(36) + b.toString(36);
}
