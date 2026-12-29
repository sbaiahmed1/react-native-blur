import {
  fitOptics,
  fitRadii,
  lensKey,
  lensMap,
  lensOffset,
  lensProfile,
  lensScale,
} from '../glassLens';
import type { LensOptics, LensShape } from '../glassLens';

const shape: LensShape = { width: 200, height: 100, radii: [30, 30, 30, 30] };
const straight: LensOptics = { bezel: 16, depth: 40, lean: 0 };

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

describe('lensProfile', () => {
  it('is full at the outer edge and nothing where the flat glass starts', () => {
    expect(lensProfile(0)).toBe(1);
    expect(lensProfile(1)).toBe(0);
  });

  it('falls all the way across the rim', () => {
    let previous = lensProfile(0);
    for (let t = 0.1; t <= 1.0001; t += 0.1) {
      const value = lensProfile(t);
      expect(value).toBeLessThan(previous);
      previous = value;
    }
  });

  it('clamps outside the rim', () => {
    expect(lensProfile(-1)).toBe(1);
    expect(lensProfile(2)).toBe(0);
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

  it('does nothing outside the rounded corner', () => {
    expect(lensOffset(1, 1, shape, straight)).toEqual([0, 0]);
  });

  it('is mirror symmetric', () => {
    const [ax, ay] = lensOffset(10, 20, shape, straight);
    const [bx, by] = lensOffset(190, 80, shape, straight);
    expect(bx).toBeCloseTo(-ax, 6);
    expect(by).toBeCloseTo(-ay, 6);
  });

  it('leans toward the centre of the shape when asked to', () => {
    // The sample direction turns toward the centre and keeps its length.
    const toCentre = (dx: number, dy: number) => {
      const length = Math.hypot(dx, dy);
      const centre = Math.hypot(98, 20);
      return (dx / length) * (98 / centre) + (dy / length) * (20 / centre);
    };
    const flat = lensOffset(2, 30, shape, straight);
    const leaning = lensOffset(2, 30, shape, { ...straight, lean: 0.5 });
    expect(toCentre(...leaning)).toBeGreaterThan(toCentre(...flat));
    expect(Math.hypot(...leaning)).toBeCloseTo(Math.hypot(...flat), 4);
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

  it('never has less than one pixel', () => {
    const tiny = lensMap(
      { width: 0.2, height: 0.2, radii: [0, 0, 0, 0] },
      straight
    );
    expect([tiny.width, tiny.height]).toEqual([1, 1]);
  });
});

describe('fitOptics', () => {
  it('keeps the rim out of the far half of a small shape', () => {
    const small: LensShape = { width: 24, height: 24, radii: [12, 12, 12, 12] };
    const fitted = fitOptics(small, { bezel: 16, depth: 40, lean: 0.3 });
    expect(fitted.bezel).toBe(12);
    expect(fitted.depth).toBe(23);
    expect(fitted.lean).toBe(0.3);
  });

  it('leaves optics that fit as they are', () => {
    expect(fitOptics(shape, straight)).toEqual(straight);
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
  });

  it('reads radii as CSS fits them', () => {
    expect(lensKey({ ...shape, radii: [500, 500, 500, 500] }, straight)).toBe(
      lensKey({ ...shape, radii: [50, 50, 50, 50] }, straight)
    );
  });
});
