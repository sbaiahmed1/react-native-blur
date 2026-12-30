import type { LensFilterSpec } from '../glassFilter.web';
import { GLASS_OPTICS, fitOptics, lensScale } from '../glassLens';
import { tintAffine } from '../glassTone';
import type { GlassTone } from '../glassTone';

const CLEAR_TONE: GlassTone = {
  lift: 0.125,
  gain: 0.95,
  dim: 0,
  saturation: 1.1,
};
const DARK_TONE: GlassTone = {
  lift: 0.125,
  gain: 0.95,
  dim: 0.57,
  saturation: 1.4,
};
const BLUE = tintAffine([0, 0.5, 1], 0.6, {
  shade: 0.47,
  vivid: 1.1,
  keep: 0.11,
});

/** The few DOM pieces the filter registry touches. */
class FakeElement {
  attributes: Record<string, string> = {};
  children: FakeElement[] = [];
  parentNode: FakeElement | null = null;
  isConnected = true;
  width = 0;
  height = 0;
  constructor(public tagName: string) {}
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  setAttributeNS(_namespace: string | null, name: string, value: string) {
    this.attributes[name] = value;
  }
  getAttribute(name: string) {
    return this.attributes[name] ?? null;
  }
  appendChild(child: FakeElement) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child: FakeElement) {
    this.children = this.children.filter((other) => other !== child);
    child.parentNode = null;
  }
  getContext() {
    return {
      createImageData: (width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4),
        width,
        height,
      }),
      putImageData: () => {},
    };
  }
  toDataURL() {
    return `data:image/png;base64,MAP${this.width}x${this.height}`;
  }
  find(tagName: string): FakeElement[] {
    return this.children.flatMap((child) => [
      ...(child.tagName === tagName ? [child] : []),
      ...child.find(tagName),
    ]);
  }
}

const globals = globalThis as { document?: unknown };

const spec: LensFilterSpec = {
  shape: { width: 120, height: 44, radii: [22, 22, 22, 22] },
  optics: { ...GLASS_OPTICS },
  dispersion: 0.14,
};

describe('lens filters', () => {
  let body: FakeElement;
  let filter: typeof import('../glassFilter.web');

  beforeEach(() => {
    jest.resetModules();
    body = new FakeElement('body');
    globals.document = {
      body,
      createElement: (name: string) => new FakeElement(name),
      createElementNS: (_namespace: string, name: string) =>
        new FakeElement(name),
    };
    filter = require('../glassFilter.web');
  });

  afterEach(() => {
    delete globals.document;
  });

  it('cannot hold a filter without a document', () => {
    delete globals.document;
    expect(filter.acquireLensFilter(spec)).toBeNull();
  });

  describe('where the page may refuse data images', () => {
    /** The one-pixel image the registry asks the page to load. */
    const probes = (): Array<
      FakeElement & { onload?: () => void; onerror?: () => void; src?: string }
    > => made.filter((element) => element.tagName === 'img');
    let made: FakeElement[];

    beforeEach(() => {
      made = [];
      const document = globals.document as {
        createElement: (name: string) => FakeElement;
      };
      const create = document.createElement;
      document.createElement = (name: string) => {
        const element = create(name);
        made.push(element);
        return element;
      };
    });

    it('asks once, with a data image, and tells everyone who asked', () => {
      const first = jest.fn();
      const second = jest.fn();
      filter.askForDataImages(first);
      filter.askForDataImages(second);
      expect(probes()).toHaveLength(1);
      expect(probes()[0]!.src).toMatch(/^data:image\/png;base64,/);
      expect(filter.dataImagesAllowed()).toBeNull();
      probes()[0]!.onload!();
      expect(first).toHaveBeenCalledWith(true);
      expect(second).toHaveBeenCalledWith(true);
      expect(filter.dataImagesAllowed()).toBe(true);
      // The answer is kept: a later question gets it at once, with no image.
      const late = jest.fn();
      filter.askForDataImages(late);
      expect(late).toHaveBeenCalledWith(true);
      expect(probes()).toHaveLength(1);
    });

    it('holds no filter once the page has refused', () => {
      const before = filter.acquireLensFilter(spec);
      expect(before).not.toBeNull();
      const answer = jest.fn();
      filter.askForDataImages(answer);
      probes()[0]!.onerror!();
      expect(answer).toHaveBeenCalledWith(false);
      expect(filter.dataImagesAllowed()).toBe(false);
      expect(
        filter.acquireLensFilter({
          ...spec,
          shape: { ...spec.shape, width: 77 },
        })
      ).toBeNull();
    });

    it('does not tell someone who withdrew the question', () => {
      const answer = jest.fn();
      const withdraw = filter.askForDataImages(answer);
      withdraw();
      probes()[0]!.onload!();
      expect(answer).not.toHaveBeenCalled();
    });

    it('waits for a page before it asks', () => {
      delete globals.document;
      const answer = jest.fn();
      filter.askForDataImages(answer);
      expect(probes()).toHaveLength(0);
      expect(answer).not.toHaveBeenCalled();
    });
  });

  it('puts one hidden svg in the page and the filter in it', () => {
    const handle = filter.acquireLensFilter(spec)!;
    expect(body.children).toHaveLength(1);
    const svg = body.children[0]!;
    expect(svg.tagName).toBe('svg');
    expect(svg.attributes['aria-hidden']).toBe('true');
    expect(svg.attributes.style).not.toContain('display:none');
    const [element] = svg.find('filter');
    expect(element!.attributes.id).toBe(handle.id);
    expect(handle.id).toMatch(/^rnblur-lens-[\w-]+$/);
  });

  it('builds the filter the way Safari accepts it', () => {
    filter.acquireLensFilter(spec);
    const [element] = body.find('filter');
    // The filter covers exactly the element and reads the map as written.
    expect(element!.attributes).toMatchObject({
      'x': '0',
      'y': '0',
      'width': '100%',
      'height': '100%',
      'color-interpolation-filters': 'sRGB',
    });
    expect(element!.attributes.filterUnits).toBeUndefined();
    // Safari draws nothing when the feImage has a subregion of its own.
    const [image] = element!.find('feImage');
    expect(image!.attributes.href).toBe('data:image/png;base64,MAP120x44');
    expect(image!.attributes['xlink:href']).toBe(image!.attributes.href);
    expect(image!.attributes.preserveAspectRatio).toBe('none');
    for (const name of ['x', 'y', 'width', 'height']) {
      expect(image!.attributes[name]).toBeUndefined();
    }
  });

  it('bends red least and blue most', () => {
    filter.acquireLensFilter(spec);
    const passes = body.find('feDisplacementMap');
    expect(passes.map((pass) => pass.attributes.result)).toEqual([
      'bent-r',
      'bent-g',
      'bent-b',
    ]);
    const [red, green, blue] = passes.map((pass) =>
      Number(pass.attributes.scale)
    );
    expect(red).toBeLessThan(green!);
    expect(green).toBeLessThan(blue!);
    expect(blue! / red!).toBeCloseTo(1.07 / 0.93, 3);
    for (const pass of passes) {
      expect(pass.attributes).toMatchObject({
        in: 'SourceGraphic',
        in2: 'map',
        xChannelSelector: 'R',
        yChannelSelector: 'G',
      });
    }
    expect(body.find('feBlend')).toHaveLength(2);
  });

  it('draws one pass without dispersion', () => {
    filter.acquireLensFilter({ ...spec, dispersion: 0 });
    expect(body.find('feDisplacementMap')).toHaveLength(1);
    expect(body.find('feColorMatrix')).toHaveLength(0);
  });

  it('fits the lens to the shape', () => {
    const small = { width: 20, height: 20, radii: [10, 10, 10, 10] } as const;
    filter.acquireLensFilter({ ...spec, shape: small, dispersion: 0 });
    const [pass] = body.find('feDisplacementMap');
    // A 20 px dot is thin glass: it bends a fraction of what a card does.
    const depth = fitOptics(small, GLASS_OPTICS).depth;
    expect(depth).toBeLessThan(GLASS_OPTICS.depth / 4);
    expect(Number(pass!.attributes.scale)).toBeCloseTo(lensScale(depth), 2);
  });

  it('draws the map larger for a layer that reaches past the glass', () => {
    filter.acquireLensFilter({ ...spec, dispersion: 0, pad: 10 });
    const [image] = body.find('feImage');
    expect(image!.attributes.href).toBe('data:image/png;base64,MAP140x64');
  });

  describe('colour steps', () => {
    const steps = () =>
      body.find('filter')[0]!.children.map((child) => child.tagName);
    const values = (index: number) =>
      body
        .find('feColorMatrix')
        [index]!.attributes.values!.split(' ')
        .map(Number);

    it('draws a tone as one matrix after the lens, and leaves alpha alone', () => {
      filter.acquireLensFilter({ ...spec, dispersion: 0, tone: CLEAR_TONE });
      expect(steps()).toEqual([
        'feImage',
        'feDisplacementMap',
        'feColorMatrix',
      ]);
      const [matrix] = body.find('feColorMatrix');
      expect(matrix!.attributes.in).toBe('lens');
      const cells = values(0);
      expect(cells).toHaveLength(20);
      // The lift of every channel, and an alpha row that keeps what comes in:
      // glass with nothing behind it stays clear.
      expect([cells[4], cells[9], cells[14]]).toEqual([0.125, 0.125, 0.125]);
      expect(cells.slice(15)).toEqual([0, 0, 0, 1, 0]);
    });

    it('draws a tint in the same matrix as the tone', () => {
      filter.acquireLensFilter({
        ...spec,
        dispersion: 0,
        tone: CLEAR_TONE,
        tint: BLUE,
      });
      expect(steps()).toEqual([
        'feImage',
        'feDisplacementMap',
        'feColorMatrix',
      ]);
      // Red loses 0.6 of what the glass alone gives it: the tint has none.
      expect(values(0)[4]).toBeCloseTo(0.125 * 0.4, 3);
    });

    it('draws a tone that dims as the product of two pictures', () => {
      filter.acquireLensFilter({
        ...spec,
        dispersion: 0,
        tone: DARK_TONE,
        tint: BLUE,
      });
      expect(steps()).toEqual([
        'feImage',
        'feDisplacementMap',
        'feColorMatrix',
        'feColorMatrix',
        'feComposite',
        'feColorMatrix',
        'feComposite',
      ]);
      const [product, kept] = body.find('feComposite');
      // The lift of the product shows only where there is a backdrop.
      expect(kept!.attributes).toMatchObject({
        in: 'tinted',
        in2: 'SourceGraphic',
        operator: 'in',
      });
      expect(product!.attributes).toMatchObject({
        in: 'colour',
        in2: 'through',
        operator: 'arithmetic',
        k1: '2',
        k2: '0',
        k3: '-0.5',
        k4: '0.125',
      });
      const [colour, through, tint] = body.find('feColorMatrix');
      expect(colour!.attributes.result).toBe('colour');
      expect(through!.attributes.result).toBe('through');
      expect(tint!.attributes.in).toBe('toned');
      // How much comes through: the gain over black.
      expect(values(1)[4]).toBe(0.95);
      // Both pictures are opaque, and the alpha comes back at the end.
      expect(values(0).slice(15)).toEqual([0, 0, 0, 0, 1]);
      expect(values(1).slice(15)).toEqual([0, 0, 0, 0, 1]);
    });

    it('keeps the alpha of a backdrop that is partly see-through under a tone that dims', () => {
      filter.acquireLensFilter({ ...spec, dispersion: 0, tone: DARK_TONE });
      const product = body.find('feComposite')[0]!.attributes;
      const k = [product.k1, product.k2, product.k3, product.k4].map(Number);
      // The filter as a browser runs it on one pixel: a colour matrix reads
      // and writes colours that are not multiplied by their alpha, the
      // arithmetic works on colours that are, and `in` multiplies by the
      // alpha of the backdrop.
      const through = (colour: number[], alpha: number): number[] => {
        const apply = (cells: number[]): number[] =>
          [0, 1, 2, 3].map((row) => {
            const at = row * 5;
            const value =
              cells[at]! * colour[0]! +
              cells[at + 1]! * colour[1]! +
              cells[at + 2]! * colour[2]! +
              cells[at + 3]! * alpha +
              cells[at + 4]!;
            return Math.min(Math.max(value, 0), 1);
          });
        const premultiplied = (pixel: number[]): number[] => [
          pixel[0]! * pixel[3]!,
          pixel[1]! * pixel[3]!,
          pixel[2]! * pixel[3]!,
          pixel[3]!,
        ];
        const a = premultiplied(apply(values(0)));
        const b = premultiplied(apply(values(1)));
        const toned = a.map((value, index) =>
          Math.min(
            Math.max(
              k[0]! * value * b[index]! +
                k[1]! * value +
                k[2]! * b[index]! +
                k[3]!,
              0
            ),
            1
          )
        );
        // Kept where the backdrop is: times its alpha, still premultiplied.
        return toned.map((value) => value * alpha);
      };
      const colour = [0.8, 0.3, 0.1];
      const solid = through(colour, 1);
      const half = through(colour, 0.5);
      // Half as much of the same colour, and as see-through as the backdrop.
      expect(half[3]).toBeCloseTo(0.5, 6);
      for (let channel = 0; channel < 3; channel++) {
        expect(half[channel]! / half[3]!).toBeCloseTo(solid[channel]!, 6);
      }
      // Nothing behind the glass stays nothing.
      expect(through([0, 0, 0], 0)).toEqual([0, 0, 0, 0]);
    });

    it('mixes in the frost before the tone', () => {
      filter.acquireLensFilter({
        ...spec,
        dispersion: 0,
        tone: CLEAR_TONE,
        frost: { share: 0.7, sigma: 16.5 },
      });
      expect(steps()).toEqual([
        'feImage',
        'feDisplacementMap',
        'feGaussianBlur',
        'feComposite',
        'feColorMatrix',
      ]);
      const [blur] = body.find('feGaussianBlur');
      // The frost is a blur of the backdrop as it is, not of the bent one.
      expect(blur!.attributes).toMatchObject({
        in: 'SourceGraphic',
        stdDeviation: '16.5',
      });
      const [mix] = body.find('feComposite');
      expect(mix!.attributes).toMatchObject({
        in: 'lens',
        in2: 'frost',
        k1: '0',
        k2: '0.3',
        k3: '0.7',
        k4: '0',
      });
      expect(body.find('feColorMatrix')[0]!.attributes.in).toBe('frosted');
    });

    it('leaves out a frost with no share', () => {
      filter.acquireLensFilter({
        ...spec,
        dispersion: 0,
        tone: CLEAR_TONE,
        frost: { share: 0, sigma: 16.5 },
      });
      expect(body.find('feGaussianBlur')).toHaveLength(0);
    });

    it('draws the colour after the three passes of a lens that disperses', () => {
      filter.acquireLensFilter({ ...spec, tone: CLEAR_TONE });
      const blends = body.find('feBlend');
      expect(blends.at(-1)!.attributes.result).toBe('lens');
      expect(body.find('feColorMatrix').at(-1)!.attributes.in).toBe('lens');
    });

    it('makes another filter for every other colour, frost or reach', () => {
      const ids = [
        {},
        { tone: CLEAR_TONE },
        { tone: { ...CLEAR_TONE, lift: 0.2 } },
        { tone: CLEAR_TONE, tint: BLUE },
        { tone: CLEAR_TONE, tint: BLUE.map((cell) => cell * 0.9) },
        { tone: CLEAR_TONE, frost: { share: 0.7, sigma: 16.5 } },
        { tone: CLEAR_TONE, frost: { share: 0.6, sigma: 16.5 } },
        { tone: CLEAR_TONE, pad: 8 },
      ].map((more) => filter.acquireLensFilter({ ...spec, ...more })!.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) expect(id).toMatch(/^rnblur-lens-[\w-]+$/);
    });
  });

  it('shares one filter between equal lenses and removes it after the last', () => {
    const first = filter.acquireLensFilter(spec)!;
    const second = filter.acquireLensFilter({ ...spec })!;
    expect(second.id).toBe(first.id);
    expect(body.find('filter')).toHaveLength(1);
    first.release();
    first.release();
    expect(body.find('filter')).toHaveLength(1);
    second.release();
    expect(body.find('filter')).toHaveLength(0);
  });

  it('gives different lenses different filters', () => {
    const a = filter.acquireLensFilter(spec)!;
    const b = filter.acquireLensFilter({
      ...spec,
      shape: { ...spec.shape, width: 121 },
    })!;
    const c = filter.acquireLensFilter({ ...spec, dispersion: 0 })!;
    expect(new Set([a.id, b.id, c.id]).size).toBe(3);
    expect(body.find('filter')).toHaveLength(3);
  });

  it('draws a map once and reuses it', () => {
    const draw = jest.fn(() => ({
      width: 4,
      height: 2,
      data: new Uint8ClampedArray(32),
      scale: 10,
    }));
    const first = filter.acquireMapFilter('custom', draw, 10, 0)!;
    first.release();
    const second = filter.acquireMapFilter('custom', draw, 10, 0)!;
    expect(draw).toHaveBeenCalledTimes(1);
    expect(second.id).toBe(first.id);
    const [image] = body.find('feImage');
    expect(image!.attributes.href).toBe('data:image/png;base64,MAP4x2');
  });

  it('does not keep the empty image of a canvas that could not draw the map', () => {
    const draw = jest.fn(() => ({
      width: 4,
      height: 2,
      data: new Uint8ClampedArray(32),
      scale: 10,
    }));
    // A canvas past the size the browser can hold answers with `data:,`.
    const real = FakeElement.prototype.toDataURL;
    FakeElement.prototype.toDataURL = () => 'data:,';
    try {
      expect(filter.acquireMapFilter('custom', draw, 10, 0)).toBeNull();
      expect(body.find('feImage')).toHaveLength(0);
    } finally {
      FakeElement.prototype.toDataURL = real;
    }
    // Once a canvas can draw it, the map is drawn: no empty one was kept.
    const lens = filter.acquireMapFilter('custom', draw, 10, 0)!;
    expect(draw).toHaveBeenCalledTimes(2);
    const [image] = body.find('feImage');
    expect(image!.attributes.href).toBe('data:image/png;base64,MAP4x2');
    lens.release();
  });

  it('gives two keys two ids, whatever is in them', () => {
    const draw = () => ({
      width: 4,
      height: 2,
      data: new Uint8ClampedArray(32),
      scale: 10,
    });
    // These differ only in characters an id cannot hold as they are.
    const keys = ['a.b', 'apb', 'a,b', 'a_b', 'a b', 'a_2eb'];
    const ids = keys.map(
      (key) => filter.acquireMapFilter(key, draw, 10, 0)!.id
    );
    expect(new Set(ids).size).toBe(keys.length);
    for (const id of ids) expect(id).toMatch(/^rnblur-lens-[\w-]+$/);
    expect(body.find('filter')).toHaveLength(keys.length);
  });

  it('holds nothing for a shape with no area', () => {
    expect(
      filter.acquireLensFilter({
        ...spec,
        shape: { width: 0, height: 44, radii: [0, 0, 0, 0] },
      })
    ).toBeNull();
    expect(body.children).toHaveLength(0);
  });

  it('makes a new host when the old one left the page', () => {
    filter.acquireLensFilter(spec)!.release();
    const svg = body.children[0]!;
    body.removeChild(svg);
    filter.acquireLensFilter(spec);
    expect(body.children).toHaveLength(1);
    expect(body.children[0]).not.toBe(svg);
  });
});
