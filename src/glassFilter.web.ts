import { dom, SVG_NS, XLINK_NS } from './glassDom.web';
import type { DomElement } from './glassDom.web';
import { fitOptics, lensKey, lensMap } from './glassLens';
import type { LensOptics, LensShape } from './glassLens';

/** What one lens filter draws. */
export interface LensFilterSpec {
  shape: LensShape;
  optics: LensOptics;
  /**
   * How much further blue bends than red, as a fraction of the refraction.
   * 0 draws one pass and no colour fringe.
   */
  dispersion: number;
}

const MAP_CACHE_SIZE = 48;
const mapUrls = new Map<string, string>();

/** The displacement map of a shape as a PNG data URL, or null where a canvas cannot draw it. */
export function lensMapUrl(
  shape: LensShape,
  optics: LensOptics
): string | null {
  const key = lensKey(shape, optics);
  const cached = mapUrls.get(key);
  if (cached !== undefined) {
    // Keep the most recently used maps.
    mapUrls.delete(key);
    mapUrls.set(key, cached);
    return cached;
  }
  const document = dom.document;
  if (!document) return null;
  const map = lensMap(shape, optics);
  const canvas = document.createElement('canvas');
  canvas.width = map.width;
  canvas.height = map.height;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const image = context.createImageData(map.width, map.height);
  image.data.set(map.data);
  context.putImageData(image, 0, 0);
  const url = canvas.toDataURL('image/png');
  mapUrls.set(key, url);
  if (mapUrls.size > MAP_CACHE_SIZE) {
    const oldest = mapUrls.keys().next().value;
    if (oldest !== undefined) mapUrls.delete(oldest);
  }
  return url;
}

let host: DomElement | null = null;

/** The hidden <svg> that holds every lens filter of the page. */
function filterHost(): DomElement | null {
  const document = dom.document;
  if (!document?.body) return null;
  if (host && host.isConnected !== false && host.parentNode) return host;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('data-rnblur-glass', '');
  // Not display:none, which stops some browsers from resolving the filters.
  svg.setAttribute(
    'style',
    'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none'
  );
  document.body.appendChild(svg);
  host = svg;
  return svg;
}

function node(
  parent: DomElement,
  name: string,
  attributes: Record<string, string | number>
): DomElement {
  const element = dom.document!.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) {
    if (key === 'href') {
      element.setAttribute('href', String(value));
      element.setAttributeNS(XLINK_NS, 'xlink:href', String(value));
    } else {
      element.setAttribute(key, String(value));
    }
  }
  return parent.appendChild(element);
}

// One colour channel of a pass, the others black.
const CHANNEL: Record<'r' | 'g' | 'b', string> = {
  r: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
  g: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
  b: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
};

function buildFilter(
  parent: DomElement,
  id: string,
  mapUrl: string,
  scale: number,
  dispersion: number
): DomElement {
  // The filter covers exactly the element, and the map fills the filter: the
  // feImage has no x, y, width or height of its own, which Safari rejects.
  const filter = node(parent, 'filter', {
    'id': id,
    'x': '0',
    'y': '0',
    'width': '100%',
    'height': '100%',
    'color-interpolation-filters': 'sRGB',
  });
  node(filter, 'feImage', {
    href: mapUrl,
    preserveAspectRatio: 'none',
    result: 'map',
  });
  const displace = (factor: number, result: string) =>
    node(filter, 'feDisplacementMap', {
      in: 'SourceGraphic',
      in2: 'map',
      scale: Number((scale * factor).toFixed(3)),
      xChannelSelector: 'R',
      yChannelSelector: 'G',
      result,
    });
  if (dispersion <= 0) {
    displace(1, 'lens');
    return filter;
  }
  // Red bends least and blue most, so the rim shows a thin colour fringe.
  const passes: Array<['r' | 'g' | 'b', number]> = [
    ['r', 1 - dispersion / 2],
    ['g', 1],
    ['b', 1 + dispersion / 2],
  ];
  for (const [channel, factor] of passes) {
    displace(factor, `bent-${channel}`);
    node(filter, 'feColorMatrix', {
      in: `bent-${channel}`,
      type: 'matrix',
      values: CHANNEL[channel],
      result: `only-${channel}`,
    });
  }
  node(filter, 'feBlend', {
    in: 'only-r',
    in2: 'only-g',
    mode: 'screen',
    result: 'rg',
  });
  node(filter, 'feBlend', { in: 'rg', in2: 'only-b', mode: 'screen' });
  return filter;
}

interface Entry {
  element: DomElement;
  users: number;
}

const filters = new Map<string, Entry>();

/** A lens filter in the page, shared by every view that asks for the same one. */
export interface LensFilterHandle {
  /** The id to reference as `url(#id)`. */
  id: string;
  /** Call when the view stops using the filter. */
  release(): void;
}

function specKey(spec: LensFilterSpec, optics: LensOptics): string {
  return `${lensKey(spec.shape, optics)}_${spec.dispersion}`;
}

/**
 * Adds the lens filter for `spec` to the page, or reuses the one already
 * there. Returns null where the page cannot hold it (no document, no canvas).
 */
export function acquireLensFilter(
  spec: LensFilterSpec
): LensFilterHandle | null {
  if (spec.shape.width < 1 || spec.shape.height < 1) return null;
  const optics = fitOptics(spec.shape, spec.optics);
  const key = specKey(spec, optics);
  const id = `rnblur-lens-${key.replace(/[^\w-]/g, 'p')}`;
  let entry = filters.get(key);
  if (!entry || !entry.element.parentNode) {
    const parent = filterHost();
    if (!parent) return null;
    const mapUrl = lensMapUrl(spec.shape, optics);
    if (mapUrl === null) return null;
    const scale = lensMap(
      { width: 1, height: 1, radii: [0, 0, 0, 0] },
      optics
    ).scale;
    entry = {
      element: buildFilter(parent, id, mapUrl, scale, spec.dispersion),
      users: 0,
    };
    filters.set(key, entry);
  }
  entry.users += 1;
  const held = entry;
  let released = false;
  return {
    id,
    release() {
      if (released) return;
      released = true;
      held.users -= 1;
      if (held.users > 0) return;
      held.element.parentNode?.removeChild(held.element);
      if (filters.get(key) === held) filters.delete(key);
    },
  };
}
