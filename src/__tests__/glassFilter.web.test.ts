import type { LensFilterSpec } from '../glassFilter.web';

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
  optics: { bezel: 16, depth: 40, lean: 0.3 },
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

  it('fits the lens to a shape smaller than its rim', () => {
    const small = { width: 20, height: 20, radii: [10, 10, 10, 10] } as const;
    filter.acquireLensFilter({ ...spec, shape: small, dispersion: 0 });
    const [pass] = body.find('feDisplacementMap');
    // The depth is clamped to 19 px, so no pixel samples past the far edge.
    expect(Number(pass!.attributes.scale)).toBeCloseTo((2 * 255 * 19) / 254, 2);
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
