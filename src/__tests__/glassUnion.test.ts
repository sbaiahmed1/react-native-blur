import { fitOptics, lensMap, lensOffset } from '../glassLens';
import type { LensOptics } from '../glassLens';
import { GLASS_LOOKS } from '../glassLook';
import {
  clusterPieces,
  growBox,
  parseColor,
  parseShadows,
  shadowReach,
  smoothMin,
  unionExtent,
  unionField,
  unionKey,
  unionMap,
  unionLight,
  unionMask,
  unionShadow,
} from '../glassUnion';
import type { UnionBox, UnionImage, UnionPiece } from '../glassUnion';

const OPTICS: LensOptics = GLASS_LOOKS.clear.optics;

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

describe('smoothMin', () => {
  it('is the plain minimum without smoothing', () => {
    expect(smoothMin(3, 5, 0)).toEqual([3, 0]);
    expect(smoothMin(5, 3, 0)).toEqual([3, 1]);
  });

  it('is the plain minimum when the two are further apart than the radius', () => {
    expect(smoothMin(1, 30, 24)).toEqual([1, 0]);
    expect(smoothMin(30, 1, 24)).toEqual([1, 1]);
  });

  it('lowers two equal distances by a quarter of the radius and shares them evenly', () => {
    const [distance, blend] = smoothMin(4, 4, 24);
    expect(distance).toBeCloseTo(4 - 6);
    expect(blend).toBeCloseTo(0.5);
  });

  it('gives the same distance in either order', () => {
    const [ab, blendAb] = smoothMin(2, 9, 24);
    const [ba, blendBa] = smoothMin(9, 2, 24);
    expect(ab).toBeCloseTo(ba);
    expect(blendAb + blendBa).toBeCloseTo(1);
    expect(ab).toBeLessThan(2);
  });
});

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

  it('groups pieces that touch or overlap even with no reach', () => {
    expect(clusterPieces([circle(0, 0, 52), circle(52, 0, 52)], 0)).toEqual([
      [0, 1],
    ]);
    expect(clusterPieces([circle(0, 0, 52), circle(40, 10, 52)], 0)).toEqual([
      [0, 1],
    ]);
    expect(clusterPieces([circle(0, 0, 52), circle(53, 0, 52)], 0)).toEqual([
      [0],
      [1],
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
  it('covers every piece on whole px, with room for a fillet', () => {
    const pieces = [circle(10.5, 4, 52), circle(80, 20.25, 40)];
    expect(unionExtent(pieces, 0)).toEqual({
      x: 10,
      y: 4,
      width: 110,
      height: 57,
    });
    expect(unionExtent(pieces, 24)).toEqual({
      x: 4,
      y: -2,
      width: 122,
      height: 69,
    });
  });

  it('is empty for no pieces', () => {
    expect(unionExtent([], 24)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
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
  ] as const)(
    'bends the backdrop under %s alone as lensMap does',
    (_name, shape) => {
      const piece: UnionPiece = { x: 7, y: 5, ...shape, optics: OPTICS };
      const layer = unionExtent([piece], 24);
      const box = growBox(layer, 30);
      const map = unionMap(unionField([piece], 24, box), box);
      const alone = lensMap(shape, fitOptics(shape, OPTICS));
      expect(
        crop(map, piece.x - box.x, piece.y - box.y, shape.width, shape.height)
      ).toEqual([...alone.data]);
      expect(map.scale).toBe(alone.scale);
    }
  );

  it('leaves two pieces further apart than the smoothing as they are alone', () => {
    const a = circle(0, 0, 52);
    const b = circle(52 + 24, 0, 52);
    const box = unionExtent([a, b], 24);
    const field = unionField([a, b], 24, box);
    const map = unionMap(field, box);
    const alone = lensMap(a, fitOptics(a, OPTICS));
    expect(crop(map, a.x - box.x, a.y - box.y, 52, 52)).toEqual([
      ...alone.data,
    ]);
    expect(crop(map, b.x - box.x, b.y - box.y, 52, 52)).toEqual([
      ...alone.data,
    ]);
    // Between them the field is lowered, but nothing there is inside yet.
    const between = field.distance[(26 - box.y) * field.columns + 64 - box.x]!;
    expect(between).toBeCloseTo(6, 0);
  });

  it('bridges two pieces once the gap is under half the smoothing', () => {
    const middle = (gap: number): number => {
      const pieces = [circle(0, 0, 52), circle(52 + gap, 0, 52)];
      const box = unionExtent(pieces, 24);
      const field = unionField(pieces, 24, box);
      // The two cells on either side of the middle of the gap.
      const row = (26 - box.y) * field.columns;
      const column = 52 + gap / 2 - box.x;
      return (
        (field.distance[row + column - 1]! + field.distance[row + column]!) / 2
      );
    };
    expect(middle(16)).toBeGreaterThan(0);
    expect(middle(8)).toBeLessThan(0);
    expect(middle(0)).toBeLessThan(-5);
  });

  it('keeps the outline of two close pieces inside what both could reach', () => {
    const pieces = [circle(0, 0, 52), circle(60, 0, 52)];
    const box = growBox(unionExtent(pieces, 24), 10);
    const smooth = unionField(pieces, 24, box);
    const hard = unionField(pieces, 0, box);
    let lowered = 0;
    for (let i = 0; i < smooth.distance.length; i++) {
      const difference = hard.distance[i]! - smooth.distance[i]!;
      expect(difference).toBeGreaterThanOrEqual(-1e-4);
      expect(difference).toBeLessThanOrEqual(6 + 1e-4);
      lowered = Math.max(lowered, difference);
    }
    expect(lowered).toBeGreaterThan(5);
  });

  it('bends a bridge toward its middle and not at all along it', () => {
    const pieces = [circle(0, 0, 52), circle(52, 0, 52)];
    const box = unionExtent(pieces, 24);
    const field = unionField(pieces, 24, box);
    const at = (x: number, y: number) => {
      const index = (y - box.y) * field.columns + x - box.x;
      return [
        field.distance[index]!,
        field.offsetX[index]!,
        field.offsetY[index]!,
      ] as const;
    };
    // The waist where the circles touch is about 18.6 px above and below the middle.
    const [topDistance, topX, topY] = at(52, 26 - 18);
    expect(topDistance).toBeLessThan(0);
    expect(topDistance).toBeGreaterThan(-2);
    expect(topY).toBeGreaterThan(5);
    expect(Math.abs(topX)).toBeLessThan(1.5);
    const [, bottomX, bottomY] = at(52, 26 + 17);
    expect(bottomY).toBeLessThan(-5);
    expect(Math.abs(bottomX)).toBeLessThan(1.5);
    const [, middleX, middleY] = at(52, 26);
    expect(Math.hypot(middleX, middleY)).toBeLessThan(1.5);
  });

  it('never samples further than the depth of the lens', () => {
    const pieces = [circle(0, 0, 52), circle(40, 12, 76), circle(110, 0, 30)];
    const box = unionExtent(pieces, 40);
    const field = unionField(pieces, 40, box);
    for (let i = 0; i < field.offsetX.length; i++) {
      expect(
        Math.hypot(field.offsetX[i]!, field.offsetY[i]!)
      ).toBeLessThanOrEqual(field.depth + 1e-3);
    }
    expect(field.depth).toBe(40);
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
    const tight = unionExtent([disc], 0);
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
    const box = unionExtent([red, blue], 24);
    const field = unionField([red, blue], 24, box);
    const tintAt = (x: number, y: number) => {
      const i = ((y - box.y) * field.columns + x - box.x) * 4;
      return [...field.tint!.slice(i, i + 4)];
    };
    expect(tintAt(26, 26)).toEqual([127.5, 0, 0, 0.5]);
    expect(tintAt(78, 26)).toEqual([0, 0, 127.5, 0.5]);
    const [r, g, b, a] = tintAt(52, 26);
    expect(a).toBeCloseTo(0.5);
    expect(r).toBeGreaterThan(40);
    expect(b).toBeGreaterThan(40);
    expect(r! + b!).toBeCloseTo(127.5, 0);
    expect(g).toBe(0);
  });

  it('keeps no tint when no piece has one', () => {
    const pieces = [circle(0, 0, 52), circle(52, 0, 52)];
    const box = unionExtent(pieces, 24);
    expect(unionField(pieces, 24, box).tint).toBeNull();
  });
});

describe('unionMask', () => {
  const pieces = [circle(0, 0, 52), circle(60, 0, 52)];
  const box: UnionBox = unionExtent(pieces, 24);
  const field = unionField(pieces, 24, box);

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
    const discBox = unionExtent([disc], 0);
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

  it.each(Object.entries(GLASS_LOOKS))(
    'reads the whole rim light and shadow of the %s glass',
    (_type, look) => {
      for (const [css, inset] of [
        [look.rim, true],
        [look.shadow, false],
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
    }
  );
});

describe('unionLight', () => {
  const disc = circle(0, 0, 52);
  const layer = unionExtent([disc], 0);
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

describe('unionShadow', () => {
  const disc = circle(0, 0, 52);
  const shadow = [
    { x: 0, y: 4, blur: 8, spread: 0, color: [0, 0, 0, 0.5] as const },
  ];
  const box = growBox(unionExtent([disc], 0), shadowReach(shadow));

  it('draws an outer shadow around the outline, moved by its offset', () => {
    const field = unionField([disc], 0, growBox(box, 1));
    const image = unionShadow(field, box, shadow);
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
    // Deep under the glass nothing is drawn: the outline mask hides it anyway.
    expect(at(26, 26)[3]).toBe(0);
  });

  it('has one pixel per cell of a coarser field', () => {
    const coarse = growBox(box, 0, 2);
    const field = unionField([disc], 0, growBox(coarse, 2, 2), 2);
    const image = unionShadow(field, coarse, shadow);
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
    const field = unionField([disc], 0, growBox(box, 1));
    const image = unionShadow(field, box, []);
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
