import {
  GLASS_OPTICS,
  LENS_OVERHANG,
  boxDistance,
  fitOptics,
  fitRadii,
  lensKey,
  lensMap,
  lensOffset,
  lensProfile,
  lensScale,
  lensStrength,
  outlinePath,
  roundedBox,
  spreadRadius,
} from '../glassLens';
import type { LensOptics, LensShape } from '../glassLens';

const shape: LensShape = { width: 200, height: 100, radii: [30, 30, 30, 30] };
// A lens that fits `shape` as it is, with the direction along the outline's own normal.
const straight: LensOptics = {
  bezel: 16,
  depth: 40,
  falloff: 1.72,
  edge: 1.49,
  bezelShare: 0.5,
  fullSize: 0,
  cornerSpread: 1,
};

describe('fitRadii', () => {
  it('keeps radii that fit', () => {
    expect(fitRadii(200, 100, [10, 20, 30, 40])).toEqual([10, 20, 30, 40]);
  });

  it('scales all four down together when two do not fit on a side', () => {
    // 80 + 80 on a 100 px side: everything shrinks by 100 / 160.
    expect(fitRadii(200, 100, [80, 80, 80, 80])).toEqual([50, 50, 50, 50]);
  });

  it('reads a negative or broken radius as square', () => {
    expect(fitRadii(100, 100, [-5, NaN, Infinity, 10])).toEqual([0, 0, 0, 10]);
  });
});

describe('outlinePath', () => {
  it('goes around a rounded rectangle, corner by corner', () => {
    expect(
      outlinePath({ width: 120, height: 44, radii: [22, 22, 22, 22] })
    ).toBe(
      'M22 0H98A22 22 0 0 1 120 22V22A22 22 0 0 1 98 44H22A22 22 0 0 1 0 22V22A22 22 0 0 1 22 0Z'
    );
  });

  it('gives every corner its own radius, and none to a square one', () => {
    expect(
      outlinePath({ width: 240, height: 160, radii: [8, 60, 0, 60] })
    ).toBe(
      'M8 0H180A60 60 0 0 1 240 60V160H60A60 60 0 0 1 0 100V8A8 8 0 0 1 8 0Z'
    );
  });

  it('fits radii that are too large, as CSS does', () => {
    expect(
      outlinePath({ width: 100, height: 40, radii: [99, 99, 99, 99] })
    ).toBe(outlinePath({ width: 100, height: 40, radii: [20, 20, 20, 20] }));
  });
});

describe('lensProfile', () => {
  it('is full at the outer edge and nothing where the flat glass starts', () => {
    expect(lensProfile(0, straight)).toBe(1);
    expect(lensProfile(1, straight)).toBe(0);
  });

  it('falls all the way across the rim', () => {
    let previous = lensProfile(0, straight);
    for (let t = 0.1; t <= 1.0001; t += 0.1) {
      const value = lensProfile(t, straight);
      expect(value).toBeLessThan(previous);
      previous = value;
    }
  });

  it('clamps outside the rim', () => {
    expect(lensProfile(-1, straight)).toBe(1);
    expect(lensProfile(2, straight)).toBe(0);
  });

  it('drops fastest just inside the outline', () => {
    const first = lensProfile(0, straight) - lensProfile(0.05, straight);
    const later = lensProfile(0.5, straight) - lensProfile(0.55, straight);
    expect(first).toBeGreaterThan(4 * later);
    // Without the edge term the fall is a plain power.
    expect(lensProfile(0.5, { falloff: 2, edge: 0 })).toBeCloseTo(0.25, 10);
  });

  it('is the rim iOS draws on a large shape', () => {
    // Where a rim pixel of a 300x180 pt card samples from on iOS 27.3, as the
    // offset in pt at a depth in pt.
    const measured: Array<[number, number]> = [
      [0.17, 52.2],
      [0.5, 46.7],
      [1.17, 39.8],
      [2.17, 33.0],
      [4.17, 23.3],
      [6.17, 16.7],
      [8.17, 11.6],
      [10.17, 7.7],
      [12.17, 4.8],
      [14.17, 2.6],
      [16.17, 1.1],
      [18.17, 0.2],
    ];
    for (const [depth, offset] of measured) {
      const model =
        GLASS_OPTICS.depth *
        lensProfile(depth / GLASS_OPTICS.bezel, GLASS_OPTICS);
      expect(Math.abs(model - offset)).toBeLessThan(0.5);
    }
  });
});

describe('lensStrength', () => {
  it('is the profile across the rim times the depth', () => {
    expect(lensStrength(0, straight)).toBe(40);
    expect(lensStrength(-4, straight)).toBeCloseTo(
      40 * lensProfile(0.25, straight),
      10
    );
    expect(lensStrength(-16, straight)).toBe(0);
    expect(lensStrength(-50, straight)).toBe(0);
  });

  it('keeps the offset of the outline a little way past it', () => {
    expect(lensStrength(LENS_OVERHANG, straight)).toBe(40);
    expect(lensStrength(LENS_OVERHANG + 0.01, straight)).toBe(0);
  });

  it('is nothing for a lens with no rim', () => {
    expect(lensStrength(-1, { ...straight, bezel: 0 })).toBe(0);
  });
});

describe('lensOffset', () => {
  it('leaves the flat middle alone', () => {
    expect(lensOffset(100, 50, shape, straight)).toEqual([0, 0]);
    expect(lensOffset(40, 50, shape, straight)).toEqual([0, 0]);
  });

  it('samples toward the inside at each edge', () => {
    const [left] = lensOffset(1, 50, shape, straight);
    const [right] = lensOffset(199, 50, shape, straight);
    const [, top] = lensOffset(100, 1, shape, straight);
    const [, bottom] = lensOffset(100, 99, shape, straight);
    expect(left).toBeGreaterThan(0);
    expect(right).toBeLessThan(0);
    expect(top).toBeGreaterThan(0);
    expect(bottom).toBeLessThan(0);
  });

  it('bends most at the edge and less further in', () => {
    const at = (x: number) => lensOffset(x, 50, shape, straight)[0];
    expect(at(0)).toBeCloseTo(40, 6);
    expect(at(4)).toBeLessThan(at(1));
    expect(at(12)).toBeLessThan(at(4));
    expect(at(16)).toBe(0);
  });

  it('follows the corner arc', () => {
    // On the diagonal of the top left corner the normal points up and left,
    // so the sample comes from down and right, equally.
    const [dx, dy] = lensOffset(12, 12, shape, straight);
    expect(dx).toBeGreaterThan(0);
    expect(dx).toBeCloseTo(dy, 5);
  });

  it('does nothing away from the rounded corner', () => {
    expect(lensOffset(1, 1, shape, straight)).toEqual([0, 0]);
  });

  it('keeps bending just past the outline, for the pixels a browser blends with', () => {
    // The corner arc passes 30 * (sqrt(2) - 1) px from the corner of the box.
    const [dx, dy] = lensOffset(8.5, 8.5, shape, straight);
    expect(Math.hypot(dx, dy)).toBeCloseTo(40, 6);
  });

  it('is mirror symmetric', () => {
    const [ax, ay] = lensOffset(10, 20, shape, straight);
    const [bx, by] = lensOffset(190, 80, shape, straight);
    expect(bx).toBeCloseTo(-ax, 6);
    expect(by).toBeCloseTo(-ay, 6);
  });

  it('turns toward the diagonal in a corner when the direction follows a rounder outline', () => {
    // 15 degrees into the top left arc, 8 px inside the outline.
    const angle = (15 * Math.PI) / 180;
    const x = 30 - 22 * Math.cos(angle);
    const y = 30 - 22 * Math.sin(angle);
    const own = lensOffset(x, y, shape, straight);
    const rounder = lensOffset(x, y, shape, {
      ...straight,
      cornerSpread: 1.55,
    });
    const turn = (dx: number, dy: number) => Math.atan2(dy, dx);
    expect(turn(...own)).toBeCloseTo(angle, 6);
    expect(turn(...rounder)).toBeGreaterThan(turn(...own) + 0.1);
    expect(turn(...rounder)).toBeLessThan(Math.PI / 4);
    // Only the direction changes.
    expect(Math.hypot(...rounder)).toBeCloseTo(Math.hypot(...own), 6);
  });

  it('keeps the mitre of a square corner', () => {
    const square: LensShape = { width: 200, height: 100, radii: [0, 0, 0, 0] };
    const optics = { ...straight, cornerSpread: 1.55 };
    // Either side of the diagonal the sample comes straight from the nearer edge.
    expect(lensOffset(4, 6, square, optics)[1]).toBeCloseTo(0, 6);
    expect(lensOffset(6, 4, square, optics)[0]).toBeCloseTo(0, 6);
  });

  it('is straight along the edge normal in the middle of a side', () => {
    expect(lensOffset(2, 50, shape, straight)[1]).toBeCloseTo(0, 6);
    expect(lensOffset(100, 2, shape, straight)[0]).toBeCloseTo(0, 6);
  });

  it('uses the radius of the corner the pixel is in', () => {
    const mixed: LensShape = { width: 200, height: 100, radii: [0, 40, 0, 0] };
    // Square top left corner: its very tip is glass. Round top right: not.
    expect(lensOffset(1, 1, mixed, straight)).not.toEqual([0, 0]);
    expect(lensOffset(199, 1, mixed, straight)).toEqual([0, 0]);
  });
});

describe('lensMap', () => {
  const map = lensMap(shape, straight);

  it('has a pixel per CSS px, fully opaque', () => {
    expect(map.width).toBe(200);
    expect(map.height).toBe(100);
    expect(map.data).toHaveLength(200 * 100 * 4);
    for (let i = 3; i < map.data.length; i += 4) {
      if (map.data[i] !== 255) throw new Error(`alpha at ${i}`);
    }
  });

  it('is neutral in the flat middle', () => {
    const i = (50 * 200 + 100) * 4;
    expect([map.data[i], map.data[i + 1], map.data[i + 2]]).toEqual([
      128, 128, 128,
    ]);
  });

  it('decodes back to the offsets through its scale', () => {
    // What an feDisplacementMap computes: scale * (byte / 255 - 0.5).
    const decode = (byte: number) => map.scale * (byte / 255 - 0.5);
    for (const [x, y] of [
      [0, 50],
      [3, 50],
      [100, 2],
      [12, 12],
      [195, 60],
    ] as Array<[number, number]>) {
      const [dx, dy] = lensOffset(x + 0.5, y + 0.5, shape, straight);
      const i = (y * 200 + x) * 4;
      expect(Math.abs(decode(map.data[i]!) - dx)).toBeLessThan(0.4);
      expect(Math.abs(decode(map.data[i + 1]!) - dy)).toBeLessThan(0.4);
    }
  });

  it('reports the scale of its depth', () => {
    expect(map.scale).toBe(lensScale(40));
    expect(lensScale(40)).toBeCloseTo(80.31, 2);
  });

  it('reaches past the shape by its padding, bending nothing out there', () => {
    const padded = lensMap(shape, straight, 10);
    expect([padded.width, padded.height]).toEqual([220, 120]);
    // The corner of the padded map is far from the glass.
    expect([padded.data[0], padded.data[1]]).toEqual([128, 128]);
    // A pixel of the glass is where it was, moved by the padding.
    for (const [x, y] of [
      [0, 50],
      [100, 2],
      [12, 12],
    ] as Array<[number, number]>) {
      const from = (y * 200 + x) * 4;
      const to = ((y + 10) * 220 + x + 10) * 4;
      expect([padded.data[to], padded.data[to + 1]]).toEqual([
        map.data[from],
        map.data[from + 1],
      ]);
    }
  });

  it('never has less than one pixel', () => {
    const tiny = lensMap(
      { width: 0.2, height: 0.2, radii: [0, 0, 0, 0] },
      straight
    );
    expect([tiny.width, tiny.height]).toEqual([1, 1]);
  });
});

describe('boxDistance', () => {
  it('is roundedBox where every radius is at most half a side', () => {
    for (const radius of [0, 8, 30, 50]) {
      for (let y = -60; y <= 60; y += 7) {
        for (let x = -110; x <= 110; x += 7) {
          const radii = [radius, radius, radius, radius] as const;
          expect(boxDistance(x, y, 100, 50, radii)).toBeCloseTo(
            roundedBox(x, y, 100, 50, radius)[0],
            9
          );
        }
      }
    }
  });

  it('follows an arc past the middle of the box', () => {
    // A tab 120 by 40, rounded on top only by 40: the arc of its top left
    // corner is around (40, 40), the middle of the bottom edge's left third.
    const radii = [40, 40, 0, 0] as const;
    const at = (x: number, y: number) =>
      boxDistance(x - 60, y - 20, 60, 20, radii);
    // 2 px from the left edge in the lower half, and 0.7 px inside the arc.
    expect(at(2, 30)).toBeCloseTo(Math.hypot(38, 10) - 40, 6);
    // The bottom left corner of the box is outside the tab.
    expect(at(0.5, 39.5)).toBeCloseTo(Math.hypot(39.5, 0.5) - 40, 6);
    expect(at(4, 4)).toBeGreaterThan(0);
    // A leaf, 40 px with radii 30, 0, 30, 0: both arcs hold its middle.
    const leaf = [30, 0, 30, 0] as const;
    expect(boxDistance(0, 0, 20, 20, leaf)).toBeCloseTo(
      Math.hypot(10, 10) - 30,
      6
    );
    expect(boxDistance(14, -14, 20, 20, leaf)).toBeCloseTo(-6, 6);
    expect(boxDistance(-19, -19, 20, 20, leaf)).toBeGreaterThan(0);
  });
});

describe('the rim of a lens map', () => {
  // Every pixel worked out, as the map was made before only its rim was.
  const whole = (lens: LensShape, optics: LensOptics, pad: number) => {
    const width = lens.width + 2 * pad;
    const height = lens.height + 2 * pad;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const [dx, dy] = lensOffset(x - pad + 0.5, y - pad + 0.5, lens, optics);
        const i = (y * width + x) * 4;
        data[i] = 128 + Math.round((127 * dx) / optics.depth);
        data[i + 1] = 128 + Math.round((127 * dy) / optics.depth);
        data[i + 2] = 128;
        data[i + 3] = 255;
      }
    }
    return data;
  };

  it.each([
    ['a sheet', { width: 300, height: 200, radii: [28, 28, 28, 28] }, 0],
    [
      'a sheet on a larger layer',
      { width: 240, height: 160, radii: [28, 28, 28, 28] },
      34,
    ],
    ['a pill', { width: 190, height: 44, radii: [22, 22, 22, 22] }, 0],
    [
      'a circle on a larger layer',
      { width: 52, height: 52, radii: [26, 26, 26, 26] },
      34,
    ],
    ['mixed corners', { width: 220, height: 180, radii: [80, 8, 0, 40] }, 3],
    [
      'a tab rounded on top only',
      { width: 120, height: 40, radii: [40, 40, 0, 0] },
      2,
    ],
    [
      'a wide sheet with large corners',
      { width: 400, height: 260, radii: [120, 120, 120, 120] },
      0,
    ],
  ] as const)(
    'is the same for %s as when every pixel is worked out',
    (_name, lens, pad) => {
      const optics = fitOptics(lens, GLASS_OPTICS);
      const map = lensMap(lens, optics, pad);
      expect(map.data).toEqual(whole(lens, optics, pad));
    }
  );

  it('leaves the middle of a large sheet alone', () => {
    const lens: LensShape = {
      width: 1400,
      height: 850,
      radii: [34, 34, 34, 34],
    };
    const optics = fitOptics(lens, GLASS_OPTICS);
    let calls = 0;
    const spy = jest.spyOn(Math, 'hypot').mockImplementation((...values) => {
      calls++;
      return Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
    });
    const map = lensMap(lens, optics);
    spy.mockRestore();
    // The middle bends nothing.
    const i = (425 * 1400 + 700) * 4;
    expect([...map.data.slice(i, i + 4)]).toEqual([128, 128, 128, 255]);
    // The direction of the lens is worked out in the rim only: under a tenth
    // of the 1.19 million pixels.
    expect(calls).toBeLessThan(1400 * 850 * 0.1);
  });
});

describe('spreadRadius', () => {
  it('is the corner radius times the spread, as far as the shape has room', () => {
    expect(spreadRadius(20, 100, 50, { cornerSpread: 1.5 })).toBe(30);
    expect(spreadRadius(40, 100, 50, { cornerSpread: 1.5 })).toBe(50);
    expect(spreadRadius(0, 100, 50, { cornerSpread: 1.5 })).toBe(0);
  });
});

describe('fitOptics', () => {
  it('keeps the rim out of the far half of a small shape', () => {
    const small: LensShape = { width: 24, height: 24, radii: [12, 12, 12, 12] };
    const fitted = fitOptics(small, straight);
    expect(fitted.bezel).toBe(12);
    expect(fitted.depth).toBe(23);
  });

  it('leaves optics that fit as they are', () => {
    expect(fitOptics(shape, straight)).toEqual(straight);
  });

  it('gives a small shape a narrower rim and a shallower lens, as iOS does', () => {
    // Measured on iOS 27.3: the rim is a third of the smaller side up to
    // 19 pt, and the depth grows with the smaller side up to 92 pt.
    const fit = (width: number, height: number) =>
      fitOptics({ width, height }, GLASS_OPTICS);
    expect(fit(300, 180).bezel).toBe(19);
    expect(fit(300, 180).depth).toBe(GLASS_OPTICS.depth);
    expect(fit(300, 100).depth).toBe(GLASS_OPTICS.depth);
    expect(fit(300, 44).bezel).toBeCloseTo(44 / 3, 10);
    expect(fit(44, 300).bezel).toBeCloseTo(44 / 3, 10);
    // 24.6 pt at a sixth of a pt inside a 44 pt pill, 36.2 pt inside a 64 pt one.
    const edge = (side: number) => {
      const fitted = fit(300, side);
      return lensStrength(-1 / 6, fitted);
    };
    expect(Math.abs(edge(44) - 24.6)).toBeLessThan(0.6);
    expect(Math.abs(edge(64) - 36.2)).toBeLessThan(0.6);
    expect(Math.abs(edge(80) - 45.3)).toBeLessThan(0.6);
  });

  it('keeps every other value', () => {
    const fitted = fitOptics({ width: 30, height: 30 }, GLASS_OPTICS);
    expect(fitted.falloff).toBe(GLASS_OPTICS.falloff);
    expect(fitted.edge).toBe(GLASS_OPTICS.edge);
    expect(fitted.cornerSpread).toBe(GLASS_OPTICS.cornerSpread);
  });

  it('gives a shape with no size no lens', () => {
    const fitted = fitOptics({ width: 0, height: 40 }, GLASS_OPTICS);
    expect([fitted.bezel, fitted.depth]).toEqual([0, 0]);
  });
});

describe('lensKey', () => {
  it('is the same for the same lens', () => {
    expect(lensKey(shape, straight)).toBe(
      lensKey({ ...shape, width: 200.2 }, { ...straight })
    );
  });

  it('changes with the size, a radius or the optics', () => {
    const key = lensKey(shape, straight);
    expect(lensKey({ ...shape, width: 201 }, straight)).not.toBe(key);
    expect(lensKey({ ...shape, radii: [30, 30, 30, 8] }, straight)).not.toBe(
      key
    );
    expect(lensKey(shape, { ...straight, depth: 20 })).not.toBe(key);
    expect(lensKey(shape, { ...straight, falloff: 2 })).not.toBe(key);
    expect(lensKey(shape, { ...straight, edge: 0 })).not.toBe(key);
    expect(lensKey(shape, { ...straight, cornerSpread: 1.5 })).not.toBe(key);
    expect(lensKey(shape, straight, 8)).not.toBe(key);
  });

  it('reads radii as CSS fits them', () => {
    expect(lensKey({ ...shape, radii: [500, 500, 500, 500] }, straight)).toBe(
      lensKey({ ...shape, radii: [50, 50, 50, 50] }, straight)
    );
  });
});
