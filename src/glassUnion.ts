/**
 * Several pieces of glass drawn as one shape, with no DOM in it. The pieces of
 * a LiquidGlassContainer that come close flow together: every gap and notch
 * between them that is too narrow for a disc of a given radius is filled,
 * which joins their outlines with round fillets. The displacement map, the
 * outline mask, the rim light and the shadow are all read from the signed
 * distance to that one outline.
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
 * The radius of the fillet that joins two pieces, per unit of the container's
 * `spacing`. Two pieces start to reach for each other when the gap between
 * them falls under twice that radius, 0.7 of the spacing, and a bridge forms
 * once a disc of that radius no longer fits through the gap.
 *
 * Fitted to captures of UIGlassContainerEffect on the iOS 27.3 simulator: two
 * 56 pt circles at gaps of 0, 8, 16 and 32 pt, with spacings of 12, 24 and
 * 40. 0.35 is the largest value that joins the same pairs with a bridge as
 * iOS does, and its outline is 1.2 pt from the one iOS draws, root mean
 * square, where the outline can be read off the captures to 1.1 pt. Apple
 * does not publish the rule, and no other shapes were measured.
 */
export const MERGE_RADIUS = 0.35;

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

/** The gap between two pieces' boxes in px: negative when they overlap, 0 when they touch. */
function boxGap(a: UnionPiece, b: UnionPiece): number {
  const dx = Math.max(a.x - (b.x + b.width), b.x - (a.x + a.width));
  const dy = Math.max(a.y - (b.y + b.height), b.y - (a.y + a.height));
  if (dx > 0 && dy > 0) return Math.hypot(dx, dy);
  return Math.max(dx, dy);
}

/**
 * Sorts pieces into the groups that draw as one shape: two pieces are in the
 * same group when their boxes are closer than `reach`, directly or through
 * other pieces. Returns the indices of each group, in order. With no reach
 * nothing is grouped, not even pieces that overlap.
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
      if (reach > 0 && boxGap(pieces[i]!, pieces[j]!) < reach) {
        parent[find(j)] = find(i);
      }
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
 * The box the merged glass is drawn in, on whole px: every piece. A fillet
 * never reaches past the pieces it joins.
 */
export function unionExtent(pieces: readonly UnionPiece[]): UnionBox {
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
  const x = Math.floor(left);
  const y = Math.floor(top);
  return { x, y, width: Math.ceil(right) - x, height: Math.ceil(bottom) - y };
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

// Which way each corner lies from the centre: top left, top right, bottom
// right, bottom left.
const SIGN_X = [-1, 1, 1, -1] as const;
const SIGN_Y = [-1, -1, 1, 1] as const;

/**
 * The signed distance from (px, py), measured from the centre of a box, to
 * its outline with the four corner radii `radii`, and the direction away from
 * the outline in `out` when one is given.
 *
 * A corner's arc is around a centre that lies its radius in from both edges.
 * A point further out than that centre both ways is in the corner, and the
 * arc is what bounds the box there. Which corner a point is in is not a
 * matter of which quarter of the box it is in: a radius can be more than half
 * a side, as on a tab that is rounded on top only, and its arc then runs past
 * the middle of the box. Two corners across from each other can even both
 * hold a point, as on a leaf with radii 30, 0, 30, 0 on 40 px. The box is
 * what lies inside its four edges and inside the arc of every corner a point
 * is in, so the distance is the largest of those: the one bound that is
 * nearest, or the one the point is outside of.
 */
function cornerDistance(
  px: number,
  py: number,
  halfWidth: number,
  halfHeight: number,
  radii: readonly [number, number, number, number],
  out?: Float64Array
): number {
  const beyondX = Math.abs(px) - halfWidth;
  const beyondY = Math.abs(py) - halfHeight;
  let most = beyondX > beyondY ? beyondX : beyondY;
  if (out) {
    const sideways = beyondX > beyondY;
    out[0] = sideways ? (px < 0 ? -1 : 1) : 0;
    out[1] = sideways ? 0 : py < 0 ? -1 : 1;
  }
  for (let k = 0; k < 4; k++) {
    const radius = radii[k]!;
    const dx = px * SIGN_X[k]! - (halfWidth - radius);
    const dy = py * SIGN_Y[k]! - (halfHeight - radius);
    if (dx > 0 && dy > 0) {
      const away = Math.sqrt(dx * dx + dy * dy);
      if (away - radius >= most) {
        most = away - radius;
        if (out) {
          out[0] = (dx / away) * SIGN_X[k]!;
          out[1] = (dy / away) * SIGN_Y[k]!;
        }
      }
    }
  }
  return most;
}

/** The signed distance from (x, y) to one piece. */
function pieceDistance(piece: Prepared, x: number, y: number): number {
  return cornerDistance(
    x - piece.cx,
    y - piece.cy,
    piece.halfWidth,
    piece.halfHeight,
    piece.radii
  );
}

/** Where a disc of the fillet radius rests on two pieces at once: its centre, and which pieces. */
interface Cusp {
  x: number;
  y: number;
  a: number;
  b: number;
}

const CUSP_STEPS = 128;

/**
 * Every place a disc of `radius` rests on pieces `a` and `b` at once without
 * lying on a third piece. Each one is where the two outlines, grown by the
 * radius, cross: found by walking around the smaller piece.
 */
function findCusps(
  prepared: readonly Prepared[],
  a: number,
  b: number,
  radius: number
): Cusp[] {
  const size = (piece: Prepared) => Math.max(piece.halfWidth, piece.halfHeight);
  const [walked, other] =
    size(prepared[a]!) <= size(prepared[b]!)
      ? [prepared[a]!, prepared[b]!]
      : [prepared[b]!, prepared[a]!];
  const far = walked.halfWidth + walked.halfHeight + radius + 1;
  // The point of the walked piece's grown outline in one direction from its centre.
  const point = (angle: number): [number, number] => {
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    let low = 0;
    let high = far;
    for (let n = 0; n < 30; n++) {
      const middle = (low + high) / 2;
      const d = pieceDistance(
        walked,
        walked.cx + middle * ux,
        walked.cy + middle * uy
      );
      if (d < radius) low = middle;
      else high = middle;
    }
    const reach = (low + high) / 2;
    return [walked.cx + reach * ux, walked.cy + reach * uy];
  };
  const inside = (angle: number): boolean => {
    const [x, y] = point(angle);
    return pieceDistance(other, x, y) < radius;
  };
  const cusps: Cusp[] = [];
  // The walk ends where it began. Asked twice, the same point can answer
  // differently when it lies right on the other outline, and a crossing next
  // to it would be counted once too often or not at all.
  const start = inside(0);
  let before = start;
  for (let step = 1; step <= CUSP_STEPS; step++) {
    const angle = (step / CUSP_STEPS) * 2 * Math.PI;
    const now = step === CUSP_STEPS ? start : inside(angle);
    if (now !== before) {
      let low = ((step - 1) / CUSP_STEPS) * 2 * Math.PI;
      let high = angle;
      for (let n = 0; n < 26; n++) {
        const middle = (low + high) / 2;
        if (inside(middle) === before) low = middle;
        else high = middle;
      }
      const [x, y] = point((low + high) / 2);
      const free = prepared.every(
        (piece, index) =>
          index === a ||
          index === b ||
          pieceDistance(piece, x, y) >= radius - 1e-3
      );
      if (free) cusps.push({ x, y, a, b });
    }
    before = now;
  }
  return cusps;
}

const NO_PIECES: readonly Prepared[] = [];

/** The side of a bucket of the grid that says what is near a cell, in px. */
const BUCKET = 32;

/**
 * For every bucket of a grid over `box`, which of `items` are within `reach`
 * of it, in the order of `items`. A cell then looks at what is near it and
 * not at the whole group, which is what keeps a group of many pieces fast.
 */
function nearBuckets<T>(
  items: readonly T[],
  bounds: (
    item: T
  ) => [left: number, top: number, right: number, bottom: number],
  box: UnionBox,
  reach: number
): { lists: T[][]; across: number; down: number } {
  const across = Math.max(1, Math.ceil(box.width / BUCKET));
  const down = Math.max(1, Math.ceil(box.height / BUCKET));
  const lists: T[][] = Array.from({ length: across * down }, () => []);
  for (const item of items) {
    const [left, top, right, bottom] = bounds(item);
    const from = Math.max(0, Math.floor((left - reach - box.x) / BUCKET));
    const to = Math.min(
      across - 1,
      Math.floor((right + reach - box.x) / BUCKET)
    );
    const first = Math.max(0, Math.floor((top - reach - box.y) / BUCKET));
    const last = Math.min(
      down - 1,
      Math.floor((bottom + reach - box.y) / BUCKET)
    );
    for (let j = first; j <= last; j++) {
      for (let i = from; i <= to; i++) lists[j * across + i]!.push(item);
    }
  }
  return { lists, across, down };
}

/**
 * Every place a disc of `radius` rests on two of the pieces and on no third
 * one: the corners of the room such a disc's centre has around the group.
 */
function allCusps(prepared: readonly Prepared[], radius: number): Cusp[] {
  const cusps: Cusp[] = [];
  if (!(radius > 0)) return cusps;
  for (let a = 0; a < prepared.length; a++) {
    for (let b = a + 1; b < prepared.length; b++) {
      const one = prepared[a]!;
      const two = prepared[b]!;
      const apart = Math.max(
        Math.abs(one.cx - two.cx) - one.halfWidth - two.halfWidth,
        Math.abs(one.cy - two.cy) - one.halfHeight - two.halfHeight
      );
      if (apart >= 2 * radius) continue;
      for (const cusp of findCusps(prepared, a, b, radius)) cusps.push(cusp);
    }
  }
  return cusps;
}

/**
 * The merged shape of `pieces` over `box`, one sample per `cell` px. `box`
 * must be on whole multiples of `cell`.
 *
 * The shape is the pieces together with every gap and notch between them that
 * a disc of `radius` does not fit in, and the distance is the signed distance
 * to its outline. Outside those fillets the lens of each cell is the lens of
 * the piece it belongs to (`lensOffset`), so one piece alone bends the
 * backdrop exactly as it does outside a group. In a fillet it bends toward the
 * centre of the disc that rests there, and the tints of the two pieces
 * nearest to the cell are mixed.
 *
 * A cell is in the shape when no disc that is clear of every piece reaches
 * it. Straight out from the nearest piece, the nearest place for such a
 * disc's centre is `radius` from that piece. If a disc there is clear of the
 * other pieces, the outline here is the piece's own. If not, the nearest
 * clear disc rests on two pieces at once, at a cusp: which two does not
 * matter, so a gap closed in by three pieces or more is filled as well.
 *
 * With `lens` false only the distance is worked out: the offsets are empty
 * and there is no tint.
 *
 * The distance is exact from the outline to as deep under the glass as
 * anything is drawn from it, and for a few px outside. Deeper inside and
 * further out it is only known to be at least that far.
 */
export function unionField(
  pieces: readonly UnionPiece[],
  radius: number,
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
  const fillet = radius > 0 ? radius : 0;
  const depth = unionDepth(pieces);
  let rim = 0;
  for (const piece of prepared) rim = Math.max(rim, piece.bezel);
  const cusps = allCusps(prepared, fillet);
  const boxed = new Float64Array(count);
  const outward = new Float64Array(2);
  // As deep as the lens bends and a rim light reaches. A cell deeper than
  // this under a piece is drawn the same whatever joins that piece.
  const deep = rim + 32;
  // What can matter to a cell: a piece that could hold the disc that rests
  // straight out from it, and a fillet point that is its nearest.
  const pieceReach = 2 * fillet + deep + 2 * cell;
  const cuspReach = fillet + deep + 2 * cell;
  const order = prepared.map((_, n) => n);
  const nearPieces = nearBuckets(
    order,
    (n) => {
      const piece = prepared[n]!;
      return [
        piece.cx - piece.halfWidth,
        piece.cy - piece.halfHeight,
        piece.cx + piece.halfWidth,
        piece.cy + piece.halfHeight,
      ];
    },
    box,
    pieceReach
  );
  const nearCusps = nearBuckets(
    cusps,
    (cusp) => [cusp.x, cusp.y, cusp.x, cusp.y],
    box,
    cuspReach
  );

  for (let row = 0; row < rows; row++) {
    const y = box.y + (row + 0.5) * cell;
    for (let column = 0; column < columns; column++) {
      const x = box.x + (column + 0.5) * cell;
      const index = row * columns + column;
      if (count === 0) {
        distance[index] = Infinity;
        continue;
      }
      const bucket =
        Math.min(nearPieces.down - 1, Math.floor((y - box.y) / BUCKET)) *
          nearPieces.across +
        Math.min(nearPieces.across - 1, Math.floor((x - box.x) / BUCKET));
      const near = nearPieces.lists[bucket]!;
      if (near.length === 0) {
        // Too far from every piece for the exact distance to matter.
        distance[index] = pieceReach;
        continue;
      }
      // The nearest piece. A piece is never nearer than its box, so the one
      // whose box is nearest goes first and most of the others drop out.
      let nearest = near[0]!;
      let merged = Infinity;
      for (const n of near) {
        const piece = prepared[n]!;
        const least = Math.max(
          Math.abs(x - piece.cx) - piece.halfWidth,
          Math.abs(y - piece.cy) - piece.halfHeight
        );
        boxed[n] = least;
        if (least < merged) {
          merged = least;
          nearest = n;
        }
      }
      merged = pieceDistance(prepared[nearest]!, x, y);
      for (const n of near) {
        if (n === nearest || boxed[n]! >= merged) continue;
        const d = pieceDistance(prepared[n]!, x, y);
        if (d < merged) {
          merged = d;
          nearest = n;
        }
      }

      // Inside a fillet the nearest point of the outline is not on a piece.
      // The disc that rests on the nearest piece straight out from here would
      // lie on another piece too, so the outline here is the disc nearest to
      // this cell that is clear of them all, whose centre is a cusp.
      let cusp: Cusp | null = null;
      let first = Infinity;
      let second = Infinity;
      let other: Cusp | null = null;
      let filled = false;
      if (merged < fillet && merged > -deep && cusps.length > 0) {
        // Only a piece this near can hold that disc.
        const within = 2 * fillet - merged;
        let crowded = false;
        for (const n of near) {
          if (n !== nearest && boxed[n]! < within) {
            crowded = true;
            break;
          }
        }
        if (crowded) {
          const piece = prepared[nearest]!;
          cornerDistance(
            x - piece.cx,
            y - piece.cy,
            piece.halfWidth,
            piece.halfHeight,
            piece.radii,
            outward
          );
          const footX = x + (fillet - merged) * outward[0]!;
          const footY = y + (fillet - merged) * outward[1]!;
          let clear = true;
          for (const n of near) {
            if (n === nearest || boxed[n]! >= within) continue;
            if (pieceDistance(prepared[n]!, footX, footY) < fillet - 1e-4) {
              clear = false;
              break;
            }
          }
          if (!clear) {
            filled = true;
            for (const candidate of nearCusps.lists[bucket]!) {
              const away = Math.hypot(x - candidate.x, y - candidate.y);
              if (away < first) {
                second = first;
                other = cusp;
                first = away;
                cusp = candidate;
              } else if (away < second) {
                second = away;
                other = candidate;
              }
            }
            // With no fillet point near, the cell is deep in a filled gap.
            merged = fillet - Math.min(first, cuspReach);
          }
        }
      }
      distance[index] = merged;
      if (!lens) continue;
      const bends = merged <= 0 && -merged < rim;
      const coloured = tint !== null && merged < 2 * cell;
      if (!bends && !coloured) continue;

      if (!filled) {
        const piece = prepared[nearest]!;
        if (coloured && piece.tint) {
          const colour = piece.tint;
          tint![index * 4] = colour[0] * colour[3];
          tint![index * 4 + 1] = colour[1] * colour[3];
          tint![index * 4 + 2] = colour[2] * colour[3];
          tint![index * 4 + 3] = colour[3];
        }
        if (!bends || !(piece.bezel > 0) || -merged >= piece.bezel) continue;
        // As lensOffset bends the backdrop under one piece.
        const px = x - piece.cx;
        const py = y - piece.cy;
        let [, nx, ny] = roundedBox(
          px,
          py,
          piece.halfWidth,
          piece.halfHeight,
          piece.smooth[corner(px, py)]
        );
        const centre = Math.hypot(px, py);
        if (piece.lean > 0 && centre > 1e-3) {
          nx += (piece.lean * px) / centre;
          ny += (piece.lean * py) / centre;
          const length = Math.hypot(nx, ny);
          if (length > 1e-3) {
            nx /= length;
            ny /= length;
          }
        }
        const strength = lensProfile(-merged / piece.bezel) * piece.depth;
        offsetX[index] = -strength * nx;
        offsetY[index] = -strength * ny;
        continue;
      }

      // In a fillet: how much of this cell is each of the two pieces nearest
      // to it. They are not always the two the disc rests on, which can be
      // far from a cell in a gap that three pieces close in.
      const one = prepared[nearest]!;
      const fromOne = pieceDistance(one, x, y);
      let two = one;
      let fromTwo = Infinity;
      for (const n of near) {
        if (n === nearest) continue;
        const d = pieceDistance(prepared[n]!, x, y);
        if (d < fromTwo) {
          fromTwo = d;
          two = prepared[n]!;
        }
      }
      const lead = (fromOne - fromTwo) / Math.max(fillet, 1);
      const share = 0.5 + 0.5 * Math.min(Math.max(lead, -1), 1);
      if (coloured) {
        let red = 0;
        let green = 0;
        let blue = 0;
        let alpha = 0;
        for (const [colour, weight] of [
          [one.tint, 1 - share],
          [two.tint, share],
        ] as const) {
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
      const bezel = one.bezel + (two.bezel - one.bezel) * share;
      if (
        !cusp ||
        !bends ||
        !(bezel > 0) ||
        -merged >= bezel ||
        !(first > 1e-3)
      ) {
        continue;
      }
      // Toward the centre of the disc. Where a bridge is thin the discs on
      // its two sides pull opposite ways, and their pulls are mixed so the
      // lens fades out along the middle of the bridge instead of flipping.
      let nx = (cusp.x - x) / first;
      let ny = (cusp.y - y) / first;
      if (other && second > 1e-3) {
        const pull =
          0.5 + 0.5 * Math.min(Math.max((second - first) / (2 * bezel), 0), 1);
        nx = nx * pull + ((other.x - x) / second) * (1 - pull);
        ny = ny * pull + ((other.y - y) / second) * (1 - pull);
      }
      const reach = one.depth + (two.depth - one.depth) * share;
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

/** The distance of a field drawn out finer: `ratio` samples per px over a box, with a border of `pad` samples around it. */
interface Fine {
  width: number;
  height: number;
  pad: number;
  /** The px one sample is wide and high. */
  stepX: number;
  stepY: number;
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
  // The image is a whole number of pixels and is stretched over the box, so
  // one pixel is not always 1 / ratio px: the samples are taken where the
  // pixels end up, or the far edge of the box would be drawn off its place.
  const across = Math.max(1, Math.round(box.width * ratio));
  const down = Math.max(1, Math.round(box.height * ratio));
  const stepX = box.width > 0 ? box.width / across : 1 / ratio;
  const stepY = box.height > 0 ? box.height / down : 1 / ratio;
  const width = across + 2 * pad;
  const height = down + 2 * pad;
  const data = new Float32Array(width * height);
  // Where each sample falls between the cell centres, worked out once per
  // column and once per row.
  const place = (
    count: number,
    start: number,
    step: number,
    origin: number,
    last: number
  ): [Int32Array, Float32Array] => {
    const at = new Int32Array(count);
    const mix = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      let u = (start + (i - pad + 0.5) * step - origin) / cell - 0.5;
      u = u < 0 ? 0 : u > last ? last : u;
      const whole = Math.min(Math.floor(u), Math.max(last - 1, 0));
      at[i] = whole;
      mix[i] = u - whole;
    }
    return [at, mix];
  };
  const [columnAt, columnMix] = place(
    width,
    box.x,
    stepX,
    field.box.x,
    columns - 1
  );
  const [rowAt, rowMix] = place(height, box.y, stepY, field.box.y, rows - 1);
  const right = columns > 1 ? 1 : 0;
  const below = rows > 1 ? columns : 0;
  for (let y = 0; y < height; y++) {
    const upper = rowAt[y]! * columns;
    const lower = upper + below;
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
  return { width, height, pad, stepX, stepY, data };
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

/** A number or a percentage, as CSS writes one. */
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?%?$/;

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
  // Only what CSS reads as a colour: three channels with commas between them
  // and the alpha after a fourth, or with spaces and the alpha after a slash.
  let channels: string[];
  let alphaText: string | undefined;
  if (call.includes(',')) {
    if (call.includes('/')) return null;
    const parts = call.split(',').map((part) => part.trim());
    if (parts.length !== 3 && parts.length !== 4) return null;
    channels = parts.slice(0, 3);
    alphaText = parts[3];
    // Written with commas, the channels are all numbers or all percentages.
    const percent = channels.filter((part) => part.endsWith('%')).length;
    if (percent !== 0 && percent !== 3) return null;
  } else {
    const sides = call.split('/');
    if (sides.length > 2) return null;
    channels = sides[0]!.trim().split(/\s+/);
    alphaText = sides[1]?.trim();
  }
  const texts = alphaText === undefined ? channels : [...channels, alphaText];
  if (channels.length !== 3 || !texts.every((text) => NUMBER.test(text))) {
    return null;
  }
  const clamp = (amount: number, most: number): number =>
    Math.min(Math.max(amount, 0), most);
  const channel = (text: string): number =>
    clamp(
      text.endsWith('%')
        ? (Number.parseFloat(text) / 100) * 255
        : Number.parseFloat(text),
      255
    );
  const alpha =
    alphaText === undefined
      ? 1
      : clamp(
          alphaText.endsWith('%')
            ? Number.parseFloat(alphaText) / 100
            : Number.parseFloat(alphaText),
          1
        );
  const colour: UnionColor = [
    channel(channels[0]!),
    channel(channels[1]!),
    channel(channels[2]!),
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

/** The shadow a group of pieces casts, at any point of the group's space. */
export interface UnionShade {
  /**
   * Writes the shadow at (x, y) into `out`: red, green and blue from 0 to 255
   * times the alpha, then the alpha from 0 to 1.
   */
  at(x: number, y: number, out: Float64Array): void;
}

/**
 * The shadow `pieces` cast together: every piece's own shadows, one over the
 * other, as CSS adds the box shadows of separate boxes. So pieces that are
 * about to merge, or have just come apart, cast the same shadow as when each
 * draws its own. A bridge between pieces casts none of its own: it lies where
 * the shadows of the pieces it joins already overlap.
 *
 * `shadows` holds outer box shadows, drawn as CSS draws them, the first one on
 * top. `pixel` is the size in px of the pixels the shadow is drawn on, which
 * softens its edge by that much.
 */
export function unionShade(
  pieces: readonly UnionPiece[],
  shadows: readonly UnionShadow[],
  pixel = 1
): UnionShade {
  const prepared = pieces.map(prepare);
  const shades = lit(shadows, 1 / pixel);
  const cover = coverage();
  // A point looks at the pieces whose shadow can reach it, not at them all.
  let far = 0;
  for (const l of shades) {
    far = Math.max(far, l.reach + Math.max(Math.abs(l.x), Math.abs(l.y)));
  }
  const area = growBox(unionExtent(pieces), Math.ceil(far) + 1);
  const near = nearBuckets(
    prepared,
    (piece) => [
      piece.cx - piece.halfWidth,
      piece.cy - piece.halfHeight,
      piece.cx + piece.halfWidth,
      piece.cy + piece.halfHeight,
    ],
    area,
    far
  );
  return {
    at(x, y, out) {
      let red = 0;
      let green = 0;
      let blue = 0;
      let alpha = 0;
      const column = Math.floor((x - area.x) / BUCKET);
      const row = Math.floor((y - area.y) / BUCKET);
      const reached =
        column >= 0 && column < near.across && row >= 0 && row < near.down
          ? near.lists[row * near.across + column]!
          : NO_PIECES;
      for (const piece of reached) {
        for (let n = shades.length - 1; n >= 0; n--) {
          const l = shades[n]!;
          const px = x - l.x - piece.cx;
          const py = y - l.y - piece.cy;
          // A piece is never nearer than its box.
          if (
            Math.abs(px) - piece.halfWidth >= l.reach ||
            Math.abs(py) - piece.halfHeight >= l.reach
          ) {
            continue;
          }
          const moved = cornerDistance(
            px,
            py,
            piece.halfWidth,
            piece.halfHeight,
            piece.radii
          );
          const shade = l.alpha * cover(l.spread - moved, l.sigma);
          if (shade <= 0) continue;
          red = l.red * shade + red * (1 - shade);
          green = l.green * shade + green * (1 - shade);
          blue = l.blue * shade + blue * (1 - shade);
          alpha = shade + alpha * (1 - shade);
        }
      }
      out[0] = red;
      out[1] = green;
      out[2] = blue;
      out[3] = alpha;
    },
  };
}

/**
 * What is drawn over the merged glass inside `box`, at `ratio` pixels per px:
 * the pieces' tints, and over them the rim light, both ending at the outline.
 * With `cast`, the image is `cast.margin` px larger than `box` on every side
 * and holds the fine part of the pieces' shadow too: inside `box` the shadow
 * from the outline on, with the edge along the glass that a coarse image
 * cannot have, and around `box` what `cast.image` leaves out of it.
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
  rim: readonly UnionShadow[],
  cast?: UnionCast
): UnionImage {
  const lights = lit(rim, ratio);
  const innerReach = lights.reduce((reach, l) => Math.max(reach, l.reach), 0);
  const fine = fineDistance(field, box, ratio, Math.ceil(shadowShift(rim)) + 1);
  const width = fine.width - 2 * fine.pad;
  const height = fine.height - 2 * fine.pad;
  // The image is wider than the box by the margin of the shadow's fine part.
  const edge = cast ? Math.round(cast.margin * ratio) : 0;
  const stride = width + 2 * edge;
  const data = new Uint8ClampedArray(stride * (height + 2 * edge) * 4);
  const cover = coverage();
  const { tint, columns, rows, cell } = field;
  // Each light reads the distance at the pixel its offset points back to.
  const moves = lights.map((l) => {
    const dx = -l.x / fine.stepX;
    const dy = -l.y / fine.stepY;
    const x = Math.floor(dx);
    const y = Math.floor(dy);
    return { step: y * fine.width + x, fx: dx - x, fy: dy - y };
  });
  const shade = new Float64Array(4);

  for (let y = 0; y < height; y++) {
    const line = (y + fine.pad) * fine.width + fine.pad;
    const py = box.y + (y + 0.5) * fine.stepY;
    for (let x = 0; x < width; x++) {
      const at = line + x;
      const d = fine.data[at]!;
      const inside = d * ratio >= 0.5 ? 0 : Math.min(0.5 - d * ratio, 1);
      let red = 0;
      let green = 0;
      let blue = 0;
      let alpha = 0;
      if (inside > 0 && (d > -innerReach || tint)) {
        if (tint) {
          const column = Math.min(
            Math.max(
              Math.floor((box.x + (x + 0.5) * fine.stepX - field.box.x) / cell),
              0
            ),
            columns - 1
          );
          const row = Math.min(
            Math.max(Math.floor((py - field.box.y) / cell), 0),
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
        red *= inside;
        green *= inside;
        blue *= inside;
        alpha *= inside;
      }
      if (cast && inside < 1) {
        // The shadow is soft: between the cells of its coarse grid it is as
        // good as worked out anew, and the edge along the glass is the
        // outline's, which is fine.
        castAt(cast, cast.whole, box.x + (x + 0.5) * fine.stepX, py, shade);
        const outside = 1 - inside;
        red += shade[0]! * outside;
        green += shade[1]! * outside;
        blue += shade[2]! * outside;
        alpha += shade[3]! * outside;
      }
      if (alpha <= 0) continue;
      const i = ((y + edge) * stride + x + edge) * 4;
      data[i] = red / alpha;
      data[i + 1] = green / alpha;
      data[i + 2] = blue / alpha;
      data[i + 3] = 255 * alpha;
    }
  }
  if (cast && edge > 0) {
    // Around the box the coarse image fades in. This one lies over it and
    // adds what is still missing, so the two make the whole shadow together.
    const whole = new Float64Array(4);
    const coarse = new Float64Array(4);
    for (let y = 0; y < height + 2 * edge; y++) {
      const inRow = y >= edge && y < height + edge;
      const py = box.y + (y - edge + 0.5) * fine.stepY;
      for (let x = 0; x < stride; x++) {
        if (inRow && x === edge) {
          // The box itself is drawn already.
          x += width - 1;
          continue;
        }
        const px = box.x + (x - edge + 0.5) * fine.stepX;
        castAt(cast, cast.whole, px, py, whole);
        castAt(cast, cast.shown, px, py, coarse);
        // What must lie over the coarse part for the two to add up to the whole.
        const alpha = (whole[3]! - coarse[3]!) / (1 - coarse[3]!);
        if (!(alpha > 0)) continue;
        const i = (y * stride + x) * 4;
        const under = 1 - alpha;
        data[i] = (whole[0]! - coarse[0]! * under) / alpha;
        data[i + 1] = (whole[1]! - coarse[1]! * under) / alpha;
        data[i + 2] = (whole[2]! - coarse[2]! * under) / alpha;
        data[i + 3] = 255 * alpha;
      }
    }
  }
  return { width: stride, height: height + 2 * edge, data };
}

/**
 * How many cells of its coarse part the fine part of a cast shadow goes past
 * the box of the glass. Four, so it is a whole number of image pixels at any
 * sharpness that is a multiple of a quarter.
 */
export const CAST_MARGIN = 4;

/** The shadow around a shape, drawn in two parts that fade into each other. */
export interface UnionCast {
  shade: UnionShade;
  /**
   * The coarse part: the shadow over `box`, one pixel per `cell` px, without
   * the box of the glass and what is next to it. It is stretched over `box`
   * under the image of `unionLight`, which holds the rest.
   */
  image: UnionImage;
  box: UnionBox;
  cell: number;
  /** How far past the box of the glass the fine part goes. */
  margin: number;
  columns: number;
  rows: number;
  /** The whole shadow at every pixel of `image`: red, green and blue times the alpha, then the alpha, 0 to 1. */
  whole: Float32Array;
  /** The same for what `image` shows of it. */
  shown: Float32Array;
}

/**
 * Reads one of the grids of a cast shadow between its pixels, as a browser
 * does when it stretches the image over its box.
 */
function castAt(
  cast: UnionCast,
  grid: Float32Array,
  x: number,
  y: number,
  out: Float64Array
): void {
  const { columns, rows } = cast;
  const u = (x - cast.box.x) / cast.cell - 0.5;
  const v = (y - cast.box.y) / cast.cell - 0.5;
  const left = Math.floor(u);
  const top = Math.floor(v);
  const fx = u - left;
  const fy = v - top;
  const x0 = Math.min(Math.max(left, 0), columns - 1);
  const x1 = Math.min(Math.max(left + 1, 0), columns - 1);
  const y0 = Math.min(Math.max(top, 0), rows - 1) * columns;
  const y1 = Math.min(Math.max(top + 1, 0), rows - 1) * columns;
  for (let channel = 0; channel < 4; channel++) {
    const a = grid[(y0 + x0) * 4 + channel]!;
    const b = grid[(y0 + x1) * 4 + channel]!;
    const c = grid[(y1 + x0) * 4 + channel]!;
    const d = grid[(y1 + x1) * 4 + channel]!;
    const upper = a + (b - a) * fx;
    out[channel] = upper + (c + (d - c) * fx - upper) * fy;
  }
}

/**
 * The shadow of a group of pieces around `glass`, the box their glass is drawn
 * in. `box` is where the shadow reaches, on whole multiples of `cell`.
 *
 * The shadow is soft, so most of it is one coarse image, one pixel per `cell`
 * px. Along the glass it needs a fine edge, which `unionLight` draws. The two
 * parts do not meet at a line, which would show as a seam wherever the
 * browser does not draw both on the same pixels: the coarse part is empty up
 * to `cell` px from `glass` and whole from three on, and the fine part goes
 * on to `CAST_MARGIN` cells and holds the difference.
 */
export function unionCast(
  shade: UnionShade,
  box: UnionBox,
  cell: number,
  glass: UnionBox
): UnionCast {
  const image = unionShadow(shade, box, cell);
  const { width: columns, height: rows } = image;
  const whole = new Float32Array(columns * rows * 4);
  const shown = new Float32Array(columns * rows * 4);
  const right = glass.x + glass.width;
  const bottom = glass.y + glass.height;
  for (let y = 0; y < rows; y++) {
    const py = box.y + (y + 0.5) * cell;
    const beyondY = Math.max(glass.y - py, py - bottom, 0);
    for (let x = 0; x < columns; x++) {
      const i = (y * columns + x) * 4;
      const alpha = image.data[i + 3]! / 255;
      if (alpha <= 0) continue;
      const px = box.x + (x + 0.5) * cell;
      const beyond = Math.max(glass.x - px, px - right, beyondY);
      const share = Math.min(Math.max((beyond / cell - 1) / 2, 0), 1);
      // Read back from the image, so the grids hold what a browser draws.
      const kept = Math.round(255 * alpha * share);
      image.data[i + 3] = kept;
      for (let channel = 0; channel < 3; channel++) {
        whole[i + channel] = image.data[i + channel]! * alpha;
        shown[i + channel] = image.data[i + channel]! * (kept / 255);
      }
      whole[i + 3] = alpha;
      shown[i + 3] = kept / 255;
    }
  }
  return {
    shade,
    image,
    box,
    cell,
    margin: CAST_MARGIN * cell,
    columns,
    rows,
    whole,
    shown,
  };
}

/**
 * The shadow of a group of pieces over `box`, one pixel per `cell` px. `box`
 * must be on whole multiples of `cell`.
 *
 * The image does not stop at the outline: see `unionCast`.
 */
export function unionShadow(
  shade: UnionShade,
  box: UnionBox,
  cell = 1
): UnionImage {
  const width = Math.max(1, Math.round(box.width / cell));
  const height = Math.max(1, Math.round(box.height / cell));
  const data = new Uint8ClampedArray(width * height * 4);
  const out = new Float64Array(4);
  for (let y = 0; y < height; y++) {
    const py = box.y + (y + 0.5) * cell;
    for (let x = 0; x < width; x++) {
      shade.at(box.x + (x + 0.5) * cell, py, out);
      const alpha = out[3]!;
      if (alpha <= 0) continue;
      const i = (y * width + x) * 4;
      data[i] = out[0]! / alpha;
      data[i + 1] = out[1]! / alpha;
      data[i + 2] = out[2]! / alpha;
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
