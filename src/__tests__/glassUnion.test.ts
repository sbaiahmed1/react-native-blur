import { fitOptics, lensMap, lensOffset } from '../glassLens';
import type { LensOptics } from '../glassLens';
import { GLASS_LOOKS, shadowFor } from '../glassLook';
import {
  MERGE_RADIUS,
  clusterPieces,
  growBox,
  parseColor,
  parseShadows,
  shadowReach,
  unionExtent,
  unionField,
  unionKey,
  unionMap,
  unionLight,
  unionMask,
  unionCast,
  unionShade,
  unionShadow,
} from '../glassUnion';
import type {
  UnionBox,
  UnionColor,
  UnionImage,
  UnionPiece,
} from '../glassUnion';

const OPTICS: LensOptics = GLASS_LOOKS.clear.light.optics;

const circle = (x: number, y: number, size: number): UnionPiece => ({
  x,
  y,
  width: size,
  height: size,
  radii: [size / 2, size / 2, size / 2, size / 2],
  optics: OPTICS,
});

/** The bytes of `map` inside the rectangle at (left, top), `width` by `height` px. */
function crop(
  map: { width: number; data: Uint8ClampedArray },
  left: number,
  top: number,
  width: number,
  height: number
): number[] {
  const out: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = ((y + top) * map.width + x + left) * 4;
      out.push(
        map.data[i]!,
        map.data[i + 1]!,
        map.data[i + 2]!,
        map.data[i + 3]!
      );
    }
  }
  return out;
}

const pixel = (image: UnionImage, x: number, y: number): number[] => {
  const i = (y * image.width + x) * 4;
  return [...image.data.slice(i, i + 4)];
};

describe('clusterPieces', () => {
  it('groups the pieces that are closer than the reach', () => {
    const pieces = [circle(0, 0, 52), circle(62, 0, 52), circle(300, 0, 52)];
    expect(clusterPieces(pieces, 24)).toEqual([[0, 1], [2]]);
    expect(clusterPieces(pieces, 8)).toEqual([[0], [1], [2]]);
  });

  it('groups through a piece in between', () => {
    const pieces = [circle(0, 0, 52), circle(124, 0, 52), circle(62, 0, 52)];
    expect(clusterPieces(pieces, 24)).toEqual([[0, 1, 2]]);
  });

  it('groups nothing with no reach, not even pieces that overlap', () => {
    expect(clusterPieces([circle(0, 0, 52), circle(52, 0, 52)], 0)).toEqual([
      [0],
      [1],
    ]);
    expect(clusterPieces([circle(0, 0, 52), circle(40, 10, 52)], 0)).toEqual([
      [0],
      [1],
    ]);
    expect(clusterPieces([circle(0, 0, 52), circle(52, 0, 52)], 1)).toEqual([
      [0, 1],
    ]);
  });

  it('measures a diagonal gap along the diagonal', () => {
    const pieces = [circle(0, 0, 50), circle(70, 70, 50)];
    // 20 px apart on each axis is 28.3 px apart.
    expect(clusterPieces(pieces, 28)).toEqual([[0], [1]]);
    expect(clusterPieces(pieces, 29)).toEqual([[0, 1]]);
  });
});

describe('unionExtent and growBox', () => {
  it('covers every piece on whole px', () => {
    const pieces = [circle(10.5, 4, 52), circle(80, 20.25, 40)];
    expect(unionExtent(pieces)).toEqual({
      x: 10,
      y: 4,
      width: 110,
      height: 57,
    });
  });

  it('is empty for no pieces', () => {
    expect(unionExtent([])).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });

  it('grows a box out to whole cells', () => {
    expect(growBox({ x: 3, y: 4, width: 10, height: 9 }, 2, 4)).toEqual({
      x: 0,
      y: 0,
      width: 16,
      height: 16,
    });
  });
});

describe('unionField', () => {
  it.each([
    ['a circle', { width: 52, height: 52, radii: [26, 26, 26, 26] }],
    ['a pill', { width: 190, height: 44, radii: [22, 22, 22, 22] }],
    [
      'a card with mixed corners',
      { width: 120, height: 90, radii: [34, 8, 0, 20] },
    ],
    ['a small dot', { width: 20, height: 20, radii: [10, 10, 10, 10] }],
    // Radii over half a side: the arc of a corner runs past the middle.
    [
      'a tab rounded on top only',
      { width: 120, height: 40, radii: [40, 40, 0, 0] },
    ],
    ['a leaf', { width: 40, height: 40, radii: [30, 0, 30, 0] }],
  ] as const)(
    'bends the backdrop under %s alone as lensMap does',
    (_name, shape) => {
      const piece: UnionPiece = { x: 7, y: 5, ...shape, optics: OPTICS };
      const layer = unionExtent([piece]);
      const box = growBox(layer, 30);
      const map = unionMap(unionField([piece], 10, box), box);
      const alone = lensMap(shape, fitOptics(shape, OPTICS));
      expect(
        crop(map, piece.x - box.x, piece.y - box.y, shape.width, shape.height)
      ).toEqual([...alone.data]);
      expect(map.scale).toBe(alone.scale);
    }
  );

  it('leaves two pieces further apart than a disc of the radius as they are alone', () => {
    const a = circle(0, 0, 52);
    const b = circle(52 + 20, 0, 52);
    const box = unionExtent([a, b]);
    const field = unionField([a, b], 10, box);
    const map = unionMap(field, box);
    const alone = lensMap(a, fitOptics(a, OPTICS));
    expect(crop(map, a.x - box.x, a.y - box.y, 52, 52)).toEqual([
      ...alone.data,
    ]);
    expect(crop(map, b.x - box.x, b.y - box.y, 52, 52)).toEqual([
      ...alone.data,
    ]);
    // Half a cell from the middle of the gap, on the row under the centres.
    const between = field.distance[(26 - box.y) * field.columns + 62 - box.x]!;
    expect(between).toBeCloseTo(Math.hypot(35.5, 0.5) - 26, 4);
  });

  // Two 52 px circles `gap` apart, joined by fillets of `radius`: the discs
  // that rest on both have their centres `rise` above and below the middle.
  const joined = (gap: number, radius: number) => {
    const pieces = [circle(0, 0, 52), circle(52 + gap, 0, 52)];
    const box = growBox(unionExtent(pieces), 4);
    const field = unionField(pieces, radius, box);
    const middle = 52 + gap / 2;
    const rise = Math.sqrt((26 + radius) ** 2 - (26 + gap / 2) ** 2);
    const at = (x: number, y: number) => {
      const index =
        Math.floor(y - box.y) * field.columns + Math.floor(x - box.x);
      return {
        distance: field.distance[index]!,
        x: field.offsetX[index]!,
        y: field.offsetY[index]!,
      };
    };
    return { field, box, middle, rise, at };
  };

  it('joins two pieces with a bridge as thick as a round fillet leaves it', () => {
    const { middle, rise, at } = joined(8, 10);
    // The bridge is 9.9 px thick above and below the middle.
    expect(rise - 10).toBeCloseTo(9.9, 1);
    // Along the middle the distance is the one to the disc above or below.
    for (const y of [26.5, 20.5, 16.5, 14.5, 34.5, 37.5]) {
      const disc = Math.min(
        Math.hypot(0.5, y - (26 - rise)),
        Math.hypot(0.5, y - (26 + rise))
      );
      expect(at(middle + 0.5, y).distance).toBeCloseTo(10 - disc, 3);
    }
    expect(at(middle + 0.5, 26.5).distance).toBeLessThan(-9);
    expect(at(middle + 0.5, 17.5).distance).toBeLessThan(0);
    expect(at(middle + 0.5, 15.5).distance).toBeGreaterThan(0);
    expect(at(middle + 0.5, 36.5).distance).toBeGreaterThan(0);
  });

  it('pulls two pieces to a point toward each other before they join', () => {
    // A disc of 8.5 px still fits through a gap of 16 px between these.
    const { middle, rise, at } = joined(16, 8.5);
    expect(rise).toBeLessThan(8.5);
    expect(at(middle + 0.5, 26.5).distance).toBeGreaterThan(0);
    // The circle ends 8 px from the middle, its point 6.2 px from it.
    const tip = Math.sqrt(8.5 ** 2 - rise ** 2);
    expect(tip).toBeCloseTo(6.2, 1);
    expect(at(middle - 7.5, 26.5).distance).toBeLessThan(0);
    expect(at(middle + 7.5, 26.5).distance).toBeLessThan(0);
    expect(at(middle - 5.5, 26.5).distance).toBeGreaterThan(0);
    // Alone, the same cell is outside the circle.
    expect(joined(16, 0).at(middle - 7.5, 26.5).distance).toBeGreaterThan(0);
  });

  it('only ever adds to the pieces, and never past their box', () => {
    const pieces = [circle(0, 0, 52), circle(56, 6, 40), circle(100, 0, 52)];
    const box = growBox(unionExtent(pieces), 12);
    const merged = unionField(pieces, 12, box);
    const apart = unionField(pieces, 0, box);
    let filled = 0;
    for (let i = 0; i < merged.distance.length; i++) {
      expect(merged.distance[i]).toBeLessThanOrEqual(apart.distance[i]! + 1e-4);
      if (merged.distance[i]! < 0 && apart.distance[i]! >= 0) filled++;
      const x = box.x + (i % merged.columns) + 0.5;
      const y = box.y + Math.floor(i / merged.columns) + 0.5;
      if (x < 0 || x > 152 || y < 0 || y > 52) {
        expect(merged.distance[i]).toBeGreaterThan(0);
      }
    }
    expect(filled).toBeGreaterThan(40);
  });

  it('bends a bridge toward its middle and not at all along it', () => {
    // Touching circles: the bridge is 14.9 px thick above and below the middle.
    const { middle, rise, at } = joined(0, 10);
    expect(rise - 10).toBeCloseTo(14.9, 1);
    const top = at(middle + 0.5, 26 - 13.5);
    expect(top.distance).toBeLessThan(0);
    expect(top.distance).toBeGreaterThan(-2);
    expect(top.y).toBeGreaterThan(5);
    expect(Math.abs(top.x)).toBeLessThan(1.5);
    const bottom = at(middle + 0.5, 26 + 13.5);
    expect(bottom.y).toBeLessThan(-5);
    expect(Math.abs(bottom.x)).toBeLessThan(1.5);
    // The discs above and below pull against each other in the middle.
    const centre = at(middle + 0.5, 26.5);
    expect(Math.hypot(centre.x, centre.y)).toBeLessThan(1.5);
  });

  it('joins a piece to each of its neighbours', () => {
    const pieces = [circle(0, 0, 52), circle(56, 0, 52), circle(112, 0, 52)];
    const box = unionExtent(pieces);
    const field = unionField(pieces, 10, box);
    const row = 26 * field.columns;
    expect(field.distance[row + 54]).toBeLessThan(-5);
    expect(field.distance[row + 110]).toBeLessThan(-5);
  });

  it('rounds the corner where two pieces overlap', () => {
    const pieces = [circle(0, 0, 52), circle(40, 0, 52)];
    const box = unionExtent(pieces);
    const sharp = unionField(pieces, 0, box);
    const round = unionField(pieces, 10, box);
    // Just above where the two circles cross, 16.6 px over the middle row.
    const index = (26 - 18) * sharp.columns + 46;
    expect(sharp.distance[index]).toBeGreaterThan(0);
    expect(round.distance[index]).toBeLessThan(0);
  });

  it('never samples further than the depth of the lens', () => {
    const pieces = [circle(0, 0, 52), circle(40, 12, 76), circle(110, 0, 30)];
    const box = unionExtent(pieces);
    const field = unionField(pieces, 16, box);
    for (let i = 0; i < field.offsetX.length; i++) {
      expect(
        Math.hypot(field.offsetX[i]!, field.offsetY[i]!)
      ).toBeLessThanOrEqual(field.depth + 1e-3);
    }
    // The depth of the largest piece: a smaller one bends less.
    expect(field.depth).toBe(
      fitOptics({ width: 76, height: 76 }, OPTICS).depth
    );
    expect(field.depth).toBeGreaterThan(
      fitOptics({ width: 30, height: 30 }, OPTICS).depth
    );
  });

  it('agrees with lensOffset between the cell centres of a coarser grid', () => {
    const shape = { width: 120, height: 80, radii: [30, 30, 30, 30] } as const;
    const piece: UnionPiece = { x: 0, y: 0, ...shape, optics: OPTICS };
    const box = { x: 0, y: 0, width: 120, height: 80 };
    const field = unionField([piece], 0, box, 2);
    expect(field.columns).toBe(60);
    expect(field.rows).toBe(40);
    const optics = fitOptics(shape, OPTICS);
    const [dx, dy] = lensOffset(5, 39, shape, optics);
    const index = 19 * field.columns + 2;
    expect(field.offsetX[index]).toBeCloseTo(dx, 4);
    expect(field.offsetY[index]).toBeCloseTo(dy, 4);
    expect(unionMap(field, box).width).toBe(60);
  });

  it('maps a box wider than the field, bending nothing past it', () => {
    const disc = circle(0, 0, 52);
    const tight = unionExtent([disc]);
    const field = unionField([disc], 0, tight);
    const wide = growBox(tight, 10);
    const map = unionMap(field, wide);
    expect(map.width).toBe(72);
    expect(crop(map, 10, 10, 52, 52)).toEqual([...unionMap(field, tight).data]);
    expect(crop(map, 0, 0, 72, 10).filter((_, i) => i % 4 < 2)).toEqual(
      Array(72 * 10 * 2).fill(128)
    );
  });

  it('mixes the tints of two pieces where they join', () => {
    const red: UnionPiece = { ...circle(0, 0, 52), tint: [255, 0, 0, 0.5] };
    const blue: UnionPiece = { ...circle(52, 0, 52), tint: [0, 0, 255, 0.5] };
    const box = unionExtent([red, blue]);
    const field = unionField([red, blue], 10, box);
    const tintAt = (x: number, y: number) => {
      const i = ((y - box.y) * field.columns + x - box.x) * 4;
      return [...field.tint!.slice(i, i + 4)];
    };
    expect(tintAt(20, 26)).toEqual([127.5, 0, 0, 0.5]);
    expect(tintAt(84, 26)).toEqual([0, 0, 127.5, 0.5]);
    // In the bridge, a little to the red side of the middle.
    const [r, g, b, a] = tintAt(51, 26);
    expect(a).toBeCloseTo(0.5);
    expect(r).toBeGreaterThan(b!);
    expect(b).toBeGreaterThan(40);
    expect(r! + b!).toBeCloseTo(127.5, 3);
    expect(g).toBe(0);
  });

  it('keeps no tint when no piece has one', () => {
    const pieces = [circle(0, 0, 52), circle(52, 0, 52)];
    const box = unionExtent(pieces);
    expect(unionField(pieces, 10, box).tint).toBeNull();
  });
});

describe('unionMask', () => {
  const pieces = [circle(0, 0, 52), circle(60, 0, 52)];
  const box: UnionBox = growBox(unionExtent(pieces), 6);
  const field = unionField(pieces, 12, box);

  it('has one pixel per device pixel', () => {
    const mask = unionMask(field, box, 2);
    expect(mask.width).toBe(box.width * 2);
    expect(mask.height).toBe(box.height * 2);
  });

  it('is opaque inside the outline and clear outside it', () => {
    const mask = unionMask(field, box, 1);
    const alpha = (x: number, y: number) =>
      pixel(mask, x - box.x, y - box.y)[3];
    expect(alpha(26, 26)).toBe(255);
    expect(alpha(86, 26)).toBe(255);
    // The bridge between the two.
    expect(alpha(56, 26)).toBe(255);
    // Above the bridge and in the corners.
    expect(alpha(56, 2)).toBe(0);
    expect(alpha(1, 1)).toBe(0);
  });

  it('covers the area of a circle, edge antialiased', () => {
    const disc = circle(0, 0, 52);
    const discBox = unionExtent([disc]);
    // The field reaches past the mask, as it does when a group is drawn.
    const wide = unionField([disc], 0, growBox(discBox, 2));
    const mask = unionMask(wide, discBox, 2);
    let area = 0;
    let soft = 0;
    for (let i = 3; i < mask.data.length; i += 4) {
      area += mask.data[i]! / 255;
      if (mask.data[i]! > 0 && mask.data[i]! < 255) soft++;
    }
    expect(area / 4).toBeCloseTo(Math.PI * 26 * 26, -1);
    expect(soft).toBeGreaterThan(100);
  });
});

describe('a corner radius of more than half a side', () => {
  // A tab rounded on top only: the arcs of its top corners are as high as
  // the tab, and run down past the middle of it.
  const tab: UnionPiece = {
    x: 0,
    y: 0,
    width: 120,
    height: 40,
    radii: [40, 40, 0, 0],
    optics: OPTICS,
  };
  // As CSS draws it: how far a point is outside (above 0) or inside.
  const css = (x: number, y: number): number => {
    if (x < 40 && y < 40) return Math.hypot(x - 40, y - 40) - 40;
    if (x > 80 && y < 40) return Math.hypot(x - 80, y - 40) - 40;
    if (x < 0 && y > 40) return Math.hypot(x, y - 40);
    if (x > 120 && y > 40) return Math.hypot(x - 120, y - 40);
    return Math.max(-x, x - 120, -y, y - 40);
  };

  it('draws the outline CSS draws, with no step where the arc passes the middle', () => {
    const area = growBox(unionExtent([tab]), 2);
    const field = unionField([tab], 0, growBox(area, 2), 1, false);
    const mask = unionMask(field, area, 1);
    let opaqueOutside = 0;
    let clearInside = 0;
    for (let y = 0; y < mask.height; y++) {
      for (let x = 0; x < mask.width; x++) {
        const d = css(area.x + x + 0.5, area.y + y + 0.5);
        const alpha = pixel(mask, x, y)[3]!;
        if (d > 0.75 && alpha > 0) opaqueOutside += 1;
        if (d < -0.75 && alpha < 255) clearInside += 1;
      }
    }
    expect(opaqueOutside).toBe(0);
    expect(clearInside).toBe(0);
    // On the left edge below the middle, where a quarter-by-quarter rule
    // takes the square bottom corner's radius: 1.27 px in, the arc.
    const at = (x: number, y: number) =>
      field.distance[
        Math.floor(y - field.box.y) * field.columns +
          Math.floor(x - field.box.x)
      ]!;
    expect(at(0.5, 30.5)).toBeCloseTo(css(0.5, 30.5), 4);
    expect(at(0.5, 30.5)).toBeGreaterThan(0.5);
  });

  it('casts the shadow of that outline', () => {
    const band = [
      { x: 0, y: 0, blur: 0, spread: 0, color: [0, 0, 0, 1] as const },
    ];
    const out = new Float64Array(4);
    const shade = unionShade([tab], band);
    // Outside the arc, inside the box.
    shade.at(0.5, 30.5, out);
    expect(out[3]).toBeLessThan(0.1);
    shade.at(3.5, 30.5, out);
    expect(out[3]).toBeCloseTo(1, 5);
  });

  it('takes the nearest of two arcs where the corners across from each other overlap', () => {
    // A leaf: 40 px with radii 30, 0, 30, 0. The arcs of the two round
    // corners are around (30, 30) and (10, 10), and both corners hold the
    // middle of the box.
    const leaf: UnionPiece = {
      x: 0,
      y: 0,
      width: 40,
      height: 40,
      radii: [30, 0, 30, 0],
      optics: OPTICS,
    };
    const inside = (x: number, y: number): boolean =>
      x > 0 &&
      x < 40 &&
      y > 0 &&
      y < 40 &&
      !(x < 30 && y < 30 && Math.hypot(x - 30, y - 30) > 30) &&
      !(x > 10 && y > 10 && Math.hypot(x - 10, y - 10) > 30);
    const area = growBox(unionExtent([leaf]), 2);
    const field = unionField([leaf], 0, area, 1, false);
    const at = (x: number, y: number) =>
      field.distance[
        Math.floor(y - area.y) * field.columns + Math.floor(x - area.x)
      ]!;
    // Near the bottom right arc, in the top left corner's part too: 3.8 px
    // under the glass, and not the 27.9 px it is from the top left arc.
    expect(at(28.5, 28.5)).toBeCloseTo(Math.hypot(18.5, 18.5) - 30, 4);
    expect(at(11.5, 11.5)).toBeCloseTo(Math.hypot(18.5, 18.5) - 30, 4);
    let wrong = 0;
    for (let y = -1.5; y < 42; y++) {
      for (let x = -1.5; x < 42; x++) {
        const d = at(x, y);
        if (Math.abs(d) > 0.75 && d < 0 !== inside(x, y)) wrong += 1;
      }
    }
    expect(wrong).toBe(0);
  });

  it('merges such a tab with a neighbour along its real outline', () => {
    const pill: UnionPiece = {
      x: -40,
      y: 0,
      width: 34,
      height: 40,
      radii: [17, 17, 17, 17],
      optics: OPTICS,
    };
    expect(wrongCells([pill, tab], 8.4, css)).toBe(0);
  });
});

describe('images at a sharpness that is not a whole number', () => {
  // 54 px at 1.25 pixels per px is 67.5 pixels: the image has 68, and each
  // is a little narrower than 1 / 1.25 px once it is stretched over the box.
  const bar: UnionPiece = {
    x: 0,
    y: 0,
    width: 50,
    height: 54,
    radii: [0, 0, 0, 0],
    optics: OPTICS,
  };
  const area = { x: 0, y: 0, width: 54, height: 54 };
  const field = unionField([bar], 0, growBox(area, 2), 1, false);
  // Where the right edge of the bar is in an image, in pixels: the covered
  // part of the middle row.
  const edgeOf = (image: UnionImage, from = 0): number => {
    let covered = 0;
    const row = Math.floor(image.height / 2);
    for (let x = from; x < image.width; x++) {
      covered += pixel(image, x, row)[3]! / 255;
    }
    return covered;
  };

  it('draws the outline where the stretched image shows it', () => {
    const mask = unionMask(field, area, 1.25);
    expect(mask.width).toBe(68);
    // 50 px into a box of 54 px shown by 68 pixels, not 50 x 1.25 = 62.5.
    expect(edgeOf(mask)).toBeCloseTo((50 * 68) / 54, 1);
  });

  it('draws the tint to the same edge', () => {
    const tinted = unionField(
      [{ ...bar, tint: [0, 0, 255, 1] }],
      0,
      growBox(area, 2)
    );
    const light = unionLight(tinted, area, 1.25, []);
    expect(light.width).toBe(68);
    expect(edgeOf(light)).toBeCloseTo((50 * 68) / 54, 1);
  });
});

describe('parseShadows and parseColor', () => {
  it('reads an inset shadow with every length', () => {
    expect(
      parseShadows('inset 1px 1.5px 1px -0.5px rgba(255, 255, 255, 0.75)')
    ).toEqual([
      {
        inset: true,
        x: 1,
        y: 1.5,
        blur: 1,
        spread: -0.5,
        color: 'rgba(255, 255, 255, 0.75)',
      },
    ]);
  });

  it('reads a list, with the colour first or last', () => {
    expect(
      parseShadows('0 8px 24px rgba(0, 0, 0, 0.14), #0003 0 1px 3px')
    ).toEqual([
      {
        inset: false,
        x: 0,
        y: 8,
        blur: 24,
        spread: 0,
        color: 'rgba(0, 0, 0, 0.14)',
      },
      { inset: false, x: 0, y: 1, blur: 3, spread: 0, color: '#0003' },
    ]);
  });

  it('leaves out what it cannot read', () => {
    expect(parseShadows('none')).toEqual([]);
    expect(parseShadows('')).toEqual([]);
    expect(parseShadows('0 0 1em red')).toEqual([]);
  });

  it('reads the colours a look is written with', () => {
    expect(parseColor('rgba(255, 255, 255, 0.28)')).toEqual([
      255, 255, 255, 0.28,
    ]);
    expect(parseColor('rgb(10 20 30 / 50%)')).toEqual([10, 20, 30, 0.5]);
    expect(parseColor('#007AFF')).toEqual([0, 122, 255, 1]);
    expect(parseColor('#fff8')).toEqual([255, 255, 255, 136 / 255]);
    expect(parseColor('transparent')).toEqual([0, 0, 0, 0]);
    expect(parseColor('rebeccapurple')).toBeNull();
  });

  it('keeps a colour within what CSS draws', () => {
    // CSS clamps the alpha and the channels.
    expect(parseColor('rgba(0, 0, 255, 2)')).toEqual([0, 0, 255, 1]);
    expect(parseColor('rgb(300, -5, 0)')).toEqual([255, 0, 0, 1]);
    expect(parseColor('rgb(10 20 30 / 150%)')).toEqual([10, 20, 30, 1]);
    expect(parseColor('rgba(10, 20, 30, -1)')).toEqual([10, 20, 30, 0]);
    expect(parseColor('rgb(50%, 0%, 100%)')).toEqual([127.5, 0, 255, 1]);
  });

  it('reads nothing from what CSS does not take for a colour', () => {
    // A view on its own shows no tint for these, and neither may a group.
    expect(parseColor('rgb(10 20 30 40)')).toBeNull();
    expect(parseColor('rgb(10, 20 30)')).toBeNull();
    expect(parseColor('rgb(10, 20, 30, 0.5, 1)')).toBeNull();
    expect(parseColor('rgb(10, 20, 30,)')).toBeNull();
    expect(parseColor('rgb(10 20 30 / 0.5 / 1)')).toBeNull();
    expect(parseColor('rgb(10px 20 30)')).toBeNull();
    expect(parseColor('rgb(10 20)')).toBeNull();
    expect(parseColor('rgb(1, 2, 3 / 0.5)')).toBeNull();
    expect(parseColor('rgb(50%, 20, 30)')).toBeNull();
  });

  it.each(
    Object.entries(GLASS_LOOKS).flatMap(([type, schemes]) =>
      Object.entries(schemes).map(
        ([scheme, look]) => [`${type} ${scheme}`, look] as const
      )
    )
  )('reads the whole rim light and shadow of the %s glass', (_name, look) => {
    for (const [css, inset] of [
      [look.rim, true],
      [shadowFor(look, 56), false],
      [shadowFor(look, 300), false],
    ] as const) {
      const shadows = parseShadows(css);
      // One entry per comma outside brackets.
      const entries = css.replace(/\([^)]*\)/g, '').split(',').length;
      expect(shadows).toHaveLength(entries);
      for (const shadow of shadows) {
        expect(shadow.inset).toBe(inset);
        expect(parseColor(shadow.color)).not.toBeNull();
      }
    }
  });
});

describe('unionLight', () => {
  const disc = circle(0, 0, 52);
  const layer = unionExtent([disc]);
  const field = unionField([disc], 0, growBox(layer, 2));

  it('draws an inset shadow as a line inside the outline', () => {
    const light = unionLight(field, layer, 2, [
      { x: 0, y: 0, blur: 0, spread: 1, color: [255, 255, 255, 0.8] },
    ]);
    expect(light.width).toBe(104);
    expect(light.height).toBe(104);
    // Half a px inside the left edge, on the middle row.
    const [r, g, b, a] = pixel(light, 1, 52);
    expect([r, g, b]).toEqual([255, 255, 255]);
    expect(a).toBeGreaterThan(190);
    // Two px in the line has ended, and outside the circle there is nothing.
    expect(pixel(light, 5, 52)[3]).toBe(0);
    expect(pixel(light, 52, 52)[3]).toBe(0);
    expect(pixel(light, 1, 1)[3]).toBe(0);
  });

  it('moves an inset shadow by its offset, also by part of a pixel', () => {
    const edge = (x: number, y: number) =>
      unionLight(field, layer, 1, [
        { x, y, blur: 0, spread: 0, color: [255, 255, 255, 1] },
      ]);
    // Moved 3 px down, the light shows along the top edge and not the bottom.
    const down = edge(0, 3);
    expect(pixel(down, 26, 1)[3]).toBe(255);
    expect(pixel(down, 26, 50)[3]).toBe(0);
    // Moved half a px less, its lower edge is half as bright.
    const less = edge(0, 2.5);
    expect(pixel(less, 26, 1)[3]).toBe(255);
    expect(pixel(down, 26, 2)[3]).toBeGreaterThan(pixel(less, 26, 2)[3]!);
    expect(pixel(less, 26, 2)[3]).toBeGreaterThan(0);
  });

  it('softens a blurred inset shadow over its blur', () => {
    const glow = unionLight(field, layer, 1, [
      { x: 0, y: 0, blur: 12, spread: 0, color: [255, 255, 255, 1] },
    ]);
    const alpha = (x: number) => pixel(glow, x, 26)[3]!;
    // Half of it at the edge, falling off over about 12 px.
    expect(alpha(0)).toBeGreaterThan(100);
    expect(alpha(0)).toBeLessThan(140);
    expect(alpha(6)).toBeLessThan(alpha(2));
    expect(alpha(6)).toBeGreaterThan(20);
    expect(alpha(20)).toBe(0);
  });

  it('draws the shadow next to the glass when it is given one', () => {
    // A hard band 6 px wide around the outline.
    const band = [
      { x: 0, y: 0, blur: 0, spread: 6, color: [0, 0, 0, 1] as const },
    ];
    const pieces = [disc, circle(60, 0, 52)];
    const box = unionExtent(pieces);
    const near = unionField(pieces, 0, growBox(box, 2));
    const shade = unionShade(pieces, band, 2);
    const cast = unionCast(shade, growBox(box, 20, 2), 2, box);
    const without = unionLight(near, box, 1, []);
    const light = unionLight(near, box, 1, [], cast);
    // The image is a margin wider than the box on every side.
    expect(cast.margin).toBe(8);
    expect(light.width).toBe(box.width + 16);
    expect(light.height).toBe(box.height + 16);
    const at = (x: number, y: number) => pixel(light, x + 8, y + 8);
    // In the gap, 2.9 px from the first circle: in the band.
    expect(at(54, 30)).toEqual([0, 0, 0, 255]);
    expect(pixel(without, 54, 30)[3]).toBe(0);
    // In the corner of the box, far from both circles: past the band.
    expect(at(56, 0)[3]).toBe(0);
    // Under the glass there is no shadow, up to the antialiased edge.
    expect(at(26, 26)[3]).toBe(0);
    expect(at(86, 30)[3]).toBe(0);
    expect(at(51, 26)[3]).toBeLessThan(3);
    expect(at(52, 26)[3]).toBe(255);
  });

  it('fades the fine part of the shadow into the coarse part without a line', () => {
    const soft = [
      { x: 0, y: 4, blur: 16, spread: 2, color: [20, 30, 40, 0.5] as const },
    ];
    const box = unionExtent([disc]);
    const around = growBox(box, shadowReach(soft), 2);
    const shade = unionShade([disc], soft, 2);
    const cast = unionCast(shade, around, 2, box);
    const light = unionLight(
      unionField([disc], 0, growBox(box, 2)),
      box,
      1,
      [],
      cast
    );
    // The coarse image is empty over the glass and just next to its box.
    const coarse = (x: number, y: number) =>
      pixel(cast.image, (x - around.x) / 2, (y - around.y) / 2)[3]!;
    expect(coarse(26, 26)).toBe(0);
    expect(coarse(26, 52)).toBe(0);
    expect(coarse(26, 60)).toBeGreaterThan(40);
    // One over the other, as the page draws them, they are the whole shadow
    // at every pixel of the fine image, with no step where one ends.
    const out = new Float64Array(4);
    const over = new Float64Array(4);
    let worst = 0;
    for (let y = 0; y < light.height; y++) {
      for (let x = 0; x < light.width; x++) {
        const px = box.x - 8 + x + 0.5;
        const py = box.y - 8 + y + 0.5;
        const inBox = px > 0 && px < 52 && py > 0 && py < 52;
        // Along the glass the fine part has an edge the whole shadow has not.
        if (inBox && Math.hypot(px - 26, py - 26) < 27) continue;
        shade.at(px, py, out);
        // The coarse image, stretched as a browser stretches it.
        const u = (px - around.x) / 2 - 0.5;
        const v = (py - around.y) / 2 - 0.5;
        const read = (cx: number, cy: number) =>
          pixel(
            cast.image,
            Math.min(Math.max(cx, 0), cast.image.width - 1),
            Math.min(Math.max(cy, 0), cast.image.height - 1)
          )[3]! / 255;
        const left = Math.floor(u);
        const top = Math.floor(v);
        const fx = u - left;
        const fy = v - top;
        const under =
          (read(left, top) * (1 - fx) + read(left + 1, top) * fx) * (1 - fy) +
          (read(left, top + 1) * (1 - fx) + read(left + 1, top + 1) * fx) * fy;
        const fine = pixel(light, x, y)[3]! / 255;
        over[3] = fine + under * (1 - fine);
        worst = Math.max(worst, Math.abs(over[3] - out[3]!));
      }
    }
    // To within what 8 bits and a coarse grid can hold.
    expect(worst).toBeLessThan(0.02);
    // And the fine image ends where it adds nothing.
    let rim = 0;
    for (let x = 0; x < light.width; x++) {
      rim = Math.max(
        rim,
        pixel(light, x, 0)[3]!,
        pixel(light, x, light.height - 1)[3]!
      );
    }
    expect(rim).toBeLessThanOrEqual(2);
  });

  it('fills the outline with the tint under the rim light', () => {
    const tinted: UnionPiece = { ...disc, tint: [0, 122, 255, 0.5] };
    const light = unionLight(
      unionField([tinted], 0, growBox(layer, 2)),
      layer,
      1,
      []
    );
    const [r, g, b, a] = pixel(light, 26, 26);
    expect([r, g, b]).toEqual([0, 122, 255]);
    expect(a).toBe(128);
    expect(pixel(light, 1, 1)[3]).toBe(0);
  });
});

/**
 * How many cells `unionField` puts on the wrong side of the outline, counted
 * by a search that knows nothing of how the field is worked out: a cell is
 * outside the shape when a disc of `radius` that is clear of every piece
 * reaches it. Cells within 1 px of the outline are not counted. `last` is the
 * distance to the last piece, for one whose corners take more than half a side.
 */
function wrongCells(
  pieces: UnionPiece[],
  radius: number,
  last?: (x: number, y: number) => number
): number {
  const distanceTo = (x: number, y: number): number => {
    let least = last ? last(x, y) : Infinity;
    for (const piece of last ? pieces.slice(0, -1) : pieces) {
      const px = x - (piece.x + piece.width / 2);
      const py = y - (piece.y + piece.height / 2);
      // A piece is never nearer than its box.
      if (
        Math.abs(px) - piece.width / 2 >= least ||
        Math.abs(py) - piece.height / 2 >= least
      ) {
        continue;
      }
      const r = piece.radii[px < 0 ? (py < 0 ? 0 : 3) : py < 0 ? 1 : 2];
      const qx = Math.abs(px) - (piece.width / 2 - r);
      const qy = Math.abs(py) - (piece.height / 2 - r);
      const d =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) -
        r +
        Math.min(Math.max(qx, qy), 0);
      least = Math.min(least, d);
    }
    return least;
  };
  const box = growBox(unionExtent(pieces), Math.ceil(radius) + 4);
  const field = unionField(pieces, radius, box, 1, false);
  // Where the centre of a clear disc can be, two samples per px.
  const fine = 2;
  const pad = Math.ceil(radius) + 1;
  const width = (box.width + 2 * pad) * fine;
  const height = (box.height + 2 * pad) * fine;
  const clear = new Uint8Array(width * height);
  const sample = (index: number) => box.x - pad + (index + 0.5) / fine;
  const sampleY = (index: number) => box.y - pad + (index + 0.5) / fine;
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      if (distanceTo(sample(i), sampleY(j)) >= radius) clear[j * width + i] = 1;
    }
  }
  const open = new Uint8Array(field.columns * field.rows);
  for (let row = 0; row < field.rows; row++) {
    for (let column = 0; column < field.columns; column++) {
      if (distanceTo(box.x + column + 0.5, box.y + row + 0.5) >= radius) {
        open[row * field.columns + column] = 1;
      }
    }
  }
  for (let j = 1; j < height - 1; j++) {
    for (let i = 1; i < width - 1; i++) {
      const at = j * width + i;
      // Only the edge of the room matters: what is deeper in reaches no further.
      if (
        !clear[at] ||
        (clear[at - 1] &&
          clear[at + 1] &&
          clear[at - width] &&
          clear[at + width])
      ) {
        continue;
      }
      const cx = sample(i);
      const cy = sampleY(j);
      const top = Math.max(0, Math.floor(cy - radius - box.y));
      const bottom = Math.min(field.rows - 1, Math.ceil(cy + radius - box.y));
      const left = Math.max(0, Math.floor(cx - radius - box.x));
      const right = Math.min(field.columns - 1, Math.ceil(cx + radius - box.x));
      for (let row = top; row <= bottom; row++) {
        for (let column = left; column <= right; column++) {
          const dx = box.x + column + 0.5 - cx;
          const dy = box.y + row + 0.5 - cy;
          if (dx * dx + dy * dy < radius * radius) {
            open[row * field.columns + column] = 1;
          }
        }
      }
    }
  }
  let wrong = 0;
  for (let index = 0; index < open.length; index++) {
    const d = field.distance[index]!;
    if (Math.abs(d) > 1 && d < 0 === (open[index] === 1)) wrong += 1;
  }
  return wrong;
}

describe('unionField with three pieces or more', () => {
  const box = (x: number, y: number, w: number, h: number, r: number) =>
    ({
      x,
      y,
      width: w,
      height: h,
      radii: [r, r, r, r],
      optics: OPTICS,
    }) as UnionPiece;
  // A search bar over three chips, all 8 px apart.
  const chips = [
    box(0, 0, 320, 48, 24),
    box(0, 56, 96, 44, 22),
    box(104, 56, 96, 44, 22),
    box(208, 56, 96, 44, 22),
  ];
  const keypad = (columns: number, rows: number) =>
    Array.from({ length: columns * rows }, (_, n) =>
      box((n % columns) * 72, Math.floor(n / columns) * 72, 64, 64, 16)
    );

  it('fills a gap that a third piece sits next to', () => {
    // No disc of radius 14 fits anywhere between the bar and the chips, but
    // every place one would rest on the bar and the middle chip lies on a
    // chip next to it.
    const radius = 40 * MERGE_RADIUS;
    const area = growBox(unionExtent(chips), 4);
    const field = unionField(chips, radius, area, 1, false);
    const at = (x: number, y: number) =>
      field.distance[
        Math.floor(y - area.y) * field.columns + Math.floor(x - area.x)
      ]!;
    expect(at(48.5, 52.5)).toBeLessThan(-1);
    expect(at(152.5, 52.5)).toBeLessThan(-1);
    expect(at(256.5, 52.5)).toBeLessThan(-1);
    expect(at(100.5, 78.5)).toBeLessThan(-1);
    expect(wrongCells(chips, radius)).toBe(0);
  });

  it('agrees with a search for clear discs on layouts off one line', () => {
    expect(wrongCells(chips, 28 * MERGE_RADIUS)).toBe(0);
    expect(wrongCells(keypad(3, 2), 40 * MERGE_RADIUS)).toBe(0);
    expect(wrongCells(keypad(3, 3), 24 * MERGE_RADIUS)).toBe(0);
    // Chips that wrap onto a second line.
    expect(
      wrongCells(
        [
          box(0, 0, 78, 36, 18),
          box(90, 0, 98, 36, 18),
          box(200, 0, 58, 36, 18),
          box(0, 48, 68, 36, 18),
        ],
        60 * MERGE_RADIUS
      )
    ).toBe(0);
    // Circles with room for a disc between four of them.
    expect(
      wrongCells(
        Array.from({ length: 6 }, (_, n) =>
          box((n % 3) * 72, Math.floor(n / 3) * 72, 64, 64, 32)
        ),
        40 * MERGE_RADIUS
      )
    ).toBe(0);
  });

  it('agrees with it on rows and pairs too', () => {
    expect(wrongCells([circle(0, 0, 52), circle(60, 0, 52)], 8.4)).toBe(0);
    expect(
      wrongCells([circle(0, 0, 52), circle(58, 0, 52), circle(116, 0, 52)], 8.4)
    ).toBe(0);
    expect(
      wrongCells([box(0, 0, 160, 56, 28), box(40, 66, 90, 40, 12)], 14)
    ).toBe(0);
  });

  it('does not lose the fillet that starts where the walk around a piece starts', () => {
    // A round button, and a bar up and to the right of it whose lower edge is
    // one fillet radius above the line through the middle of the button.
    const pieces = [box(0, 0, 56, 56, 28), box(60, -30, 200, 44, 8)];
    expect(wrongCells(pieces, 14)).toBe(0);
    // And mirrored.
    expect(
      wrongCells([box(144, 0, 56, 56, 28), box(-60, -30, 200, 44, 8)], 14)
    ).toBe(0);
  });

  it('tints a filled gap with the pieces next to it, not with those its fillet rests on', () => {
    const red: UnionColor = [255, 0, 0, 1];
    const blue: UnionColor = [0, 0, 255, 1];
    const tinted = chips.map((piece, n) => ({
      ...piece,
      tint: n === 0 || n === 2 ? red : blue,
    }));
    const area = growBox(unionExtent(tinted), 4);
    const field = unionField(tinted, 40 * MERGE_RADIUS, area);
    // In the gap between the bar and the middle chip, which are both red.
    const index =
      (Math.floor(52.5 - area.y) * field.columns + Math.floor(152.5 - area.x)) *
      4;
    expect(field.tint![index + 3]).toBeCloseTo(1, 5);
    expect(field.tint![index]).toBeCloseTo(255, 3);
    expect(field.tint![index + 2]).toBeCloseTo(0, 3);
  });
});

describe('unionShade and unionShadow', () => {
  const disc = circle(0, 0, 52);
  const shadow = [
    { x: 0, y: 4, blur: 8, spread: 0, color: [0, 0, 0, 0.5] as const },
  ];
  const box = growBox(unionExtent([disc]), shadowReach(shadow));

  it('draws an outer shadow moved by its offset, under the piece too', () => {
    const image = unionShadow(unionShade([disc], shadow), box);
    expect(image.width).toBe(box.width);
    const at = (x: number, y: number) => pixel(image, x - box.x, y - box.y);
    // Under the circle the shadow shows, darkest next to the edge.
    const below = at(26, 54)[3]!;
    expect(at(26, 54).slice(0, 3)).toEqual([0, 0, 0]);
    expect(below).toBeGreaterThan(60);
    expect(below).toBeLessThanOrEqual(128);
    expect(at(26, 60)[3]).toBeLessThan(below);
    expect(at(26, 60)[3]).toBeGreaterThan(0);
    // Above it there is less, since the shadow is moved down.
    expect(at(26, -3)[3]).toBeLessThan(below);
    // The image does not stop at the outline: what draws it cuts it there.
    expect(at(26, 26)[3]).toBe(128);
  });

  it('adds the shadows of two pieces as CSS adds those of two boxes', () => {
    const other = circle(60, 0, 52);
    const out = new Float64Array(4);
    const alphaAt = (pieces: UnionPiece[], x: number, y: number) => {
      unionShade(pieces, shadow).at(x, y, out);
      return out[3]!;
    };
    // In the middle of the gap, under the widest part of both.
    const one = alphaAt([disc], 56, 34);
    const two = alphaAt([other], 56, 34);
    expect(one).toBeGreaterThan(0.02);
    expect(two).toBeCloseTo(one, 6);
    expect(alphaAt([disc, other], 56, 34)).toBeCloseTo(
      1 - (1 - one) * (1 - two),
      6
    );
    // Far from the second piece only the first one's shadow is left.
    expect(alphaAt([disc, other], -4, 30)).toBeCloseTo(
      alphaAt([disc], -4, 30),
      6
    );
  });

  it('has one pixel per cell of a coarser image', () => {
    const coarse = growBox(box, 0, 2);
    const image = unionShadow(unionShade([disc], shadow, 2), coarse, 2);
    expect(image.width).toBe(coarse.width / 2);
    expect(image.height).toBe(coarse.height / 2);
    const middle = Math.round((26 - coarse.x) / 2);
    const under = Math.round((56 - coarse.y) / 2);
    expect(pixel(image, middle, under)[3]).toBeGreaterThan(40);
  });

  it('reaches as far as the shadow can be seen', () => {
    expect(
      shadowReach([
        { x: 0, y: 8, blur: 24, spread: 0, color: [0, 0, 0, 0.14] },
        { x: 0, y: 1, blur: 3, spread: 2, color: [0, 0, 0, 0.1] },
      ])
    ).toBe(38);
    expect(shadowReach([])).toBe(0);
  });

  it('is empty without shadows', () => {
    const image = unionShadow(unionShade([disc], []), box);
    expect(image.data.every((byte) => byte === 0)).toBe(true);
  });
});

describe('unionKey', () => {
  it('is the same for the same layout and different for another', () => {
    const a = unionKey([0, 0, 52, 52, 26, 'clear']);
    expect(unionKey([0, 0, 52, 52, 26, 'clear'])).toBe(a);
    expect(unionKey([0, 0.5, 52, 52, 26, 'clear'])).not.toBe(a);
    expect(unionKey([0, 0, 52, 52, 26, 'regular'])).not.toBe(a);
    expect(a).toMatch(/^[0-9a-z]+$/);
  });
});
