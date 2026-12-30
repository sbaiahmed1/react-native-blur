import { dom, SVG_NS, XLINK_NS } from './glassDom.web';
import type { DomElement } from './glassDom.web';
import { fitOptics, lensKey, lensMap, lensScale } from './glassLens';
import type { LensMap, LensOptics, LensShape } from './glassLens';
import { composeAffine, matrixValues, toneSteps } from './glassTone';
import type { ColorAffine, GlassFrost, GlassTone } from './glassTone';

/** What one lens filter draws. */
export interface LensFilterSpec {
  shape: LensShape;
  optics: LensOptics;
  /**
   * How much further blue bends than red, as a fraction of the refraction.
   * 0 draws one pass and no colour fringe.
   */
  dispersion: number;
  /**
   * How far in px the layer the filter is on reaches past the glass on every
   * side. The lens map is drawn that much larger and bends nothing out there.
   */
  pad?: number;
  /** The far more blurred picture the glass mixes in. Without it there is none. */
  frost?: GlassFrost | null;
  /** What the glass does to the colours behind it. Without it they are left alone. */
  tone?: GlassTone | null;
  /** What the tint does to the colour of the glass, after `tone`. */
  tint?: ColorAffine | null;
}

/** What a lens filter does after the lens: the glass's frost, its tone, then its tint. */
export interface LensFilterColor {
  frost?: GlassFrost | null;
  tone?: GlassTone | null;
  tint?: ColorAffine | null;
}

const MAP_CACHE_SIZE = 48;
const mapUrls = new Map<string, string>();

/**
 * A key as part of an element id: every character an id or a `url(#…)` could
 * trip over is written as `_` and its code. `_` is written that way too, so
 * two keys never give one id, and one view never gets the filter of another.
 */
function filterId(key: string): string {
  return key.replace(
    /[^a-zA-Z0-9-]/g,
    (char) => `_${char.charCodeAt(0).toString(16).padStart(2, '0')}`
  );
}

/**
 * A displacement map as a PNG data URL, drawn once per `key` and then cached.
 * Null where a canvas cannot draw it.
 */
export function mapUrl(key: string, draw: () => LensMap): string | null {
  const cached = mapUrls.get(key);
  if (cached !== undefined) {
    // Keep the most recently used maps.
    mapUrls.delete(key);
    mapUrls.set(key, cached);
    return cached;
  }
  const document = dom.document;
  if (!document) return null;
  const map = draw();
  const canvas = document.createElement('canvas');
  canvas.width = map.width;
  canvas.height = map.height;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const image = context.createImageData(map.width, map.height);
  image.data.set(map.data);
  context.putImageData(image, 0, 0);
  const url = canvas.toDataURL('image/png');
  // A canvas too large for the browser gives `data:,`: an empty image, which
  // must not stand in for the map of every later lens with this key.
  if (!url.startsWith('data:image/png')) return null;
  mapUrls.set(key, url);
  if (mapUrls.size > MAP_CACHE_SIZE) {
    const oldest = mapUrls.keys().next().value;
    if (oldest !== undefined) mapUrls.delete(oldest);
  }
  return url;
}

/** The displacement map of a rounded rectangle as a PNG data URL, or null where a canvas cannot draw it. */
export function lensMapUrl(
  shape: LensShape,
  optics: LensOptics
): string | null {
  return mapUrl(lensKey(shape, optics), () => lensMap(shape, optics));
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

/**
 * Adds the colour steps to a filter, after the lens: what the glass does to
 * the bent backdrop (`lens`), then what its tint does. They are colour
 * primitives only, which cost little and need no size.
 */
function buildColor(filter: DomElement, color: LensFilterColor): void {
  const { frost, tone, tint } = color;
  if (frost && frost.share > 0 && frost.sigma > 0) {
    // What is behind the glass once more, far more blurred and not bent,
    // mixed into the bent picture: on iOS only the sharper picture goes
    // through the lens. The blur reads nothing past the layer and thins out
    // toward its edge, which is why the layer reaches past the glass.
    node(filter, 'feGaussianBlur', {
      in: 'SourceGraphic',
      stdDeviation: frost.sigma,
      result: 'frost',
    });
    node(filter, 'feComposite', {
      in: 'lens',
      in2: 'frost',
      operator: 'arithmetic',
      k1: 0,
      k2: Number((1 - frost.share).toFixed(4)),
      k3: Number(frost.share.toFixed(4)),
      k4: 0,
      result: 'frosted',
    });
    buildTone(filter, 'frosted', tone, tint);
    return;
  }
  buildTone(filter, 'lens', tone, tint);
}

function buildTone(
  filter: DomElement,
  from: string,
  tone: GlassTone | null | undefined,
  tint: ColorAffine | null | undefined
): void {
  const matrix = (
    source: string,
    affine: ColorAffine,
    result?: string,
    opaque = false
  ) =>
    node(filter, 'feColorMatrix', {
      in: source,
      type: 'matrix',
      values: matrixValues(affine, opaque),
      ...(result ? { result } : null),
    });
  if (!tone) {
    if (tint) matrix(from, tint);
    return;
  }
  const steps = toneSteps(tone);
  if (steps.kind === 'matrix') {
    matrix(from, tint ? composeAffine(tint, steps.affine) : steps.affine);
    return;
  }
  // Both pictures are made opaque: their product is then that of the colours
  // alone. Behind a backdrop that is partly see-through, as inside an
  // ancestor that fades or over a page with no background, a product of
  // pictures that kept their alpha would be far too clear.
  matrix(from, steps.colour, 'colour', true);
  matrix(from, steps.through, 'through', true);
  node(filter, 'feComposite', {
    in: 'colour',
    in2: 'through',
    operator: 'arithmetic',
    k1: 2,
    k2: 0,
    k3: -0.5,
    k4: Number(steps.lift.toFixed(4)),
    result: 'toned',
  });
  if (tint) matrix('toned', tint, 'tinted');
  // The product is opaque and has the lift everywhere, also where nothing is
  // behind the glass. It gets the alpha of the backdrop back here.
  node(filter, 'feComposite', {
    in: tint ? 'tinted' : 'toned',
    in2: 'SourceGraphic',
    operator: 'in',
  });
}

/** A short text that is different for every different set of colour steps. */
function colorKey(color: LensFilterColor): string {
  const { frost, tone, tint } = color;
  if (!frost && !tone && !tint) return '';
  const numbers = [
    ...(frost ? [frost.share, frost.sigma] : []),
    ...(tone ? [tone.lift, tone.gain, tone.dim, tone.saturation] : []),
    ...(tint ?? []),
  ];
  return `${frost ? 'f' : ''}${tone ? 't' : 'n'}${numbers
    .map((value) => Math.round(value * 1000).toString(36))
    .join('.')}`;
}

function buildFilter(
  parent: DomElement,
  id: string,
  mapHref: string,
  scale: number,
  dispersion: number,
  color: LensFilterColor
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
    href: mapHref,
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
    buildColor(filter, color);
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
  node(filter, 'feBlend', {
    in: 'rg',
    in2: 'only-b',
    mode: 'screen',
    result: 'lens',
  });
  buildColor(filter, color);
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

/** A transparent PNG of one pixel. */
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4AWMAAQAABQABNtCI3QAAAABJRU5ErkJggg==';

let dataImages: boolean | null = null;
let askedForDataImages = false;
const dataImageAnswers = new Set<(allowed: boolean) => void>();

/**
 * Asks the page, once, whether it lets a `data:` image load. The lens map and
 * the outline of merged glass are such images, and a Content-Security-Policy
 * whose `img-src` leaves `data:` out refuses them, which would leave the
 * glass unbent or masked away. `answer` is called when the page has answered,
 * and at once if it already has. Until then the glass goes ahead as if the
 * answer were yes. Returns what withdraws the question.
 */
export function askForDataImages(
  answer: (allowed: boolean) => void
): () => void {
  if (dataImages !== null) {
    answer(dataImages);
    return () => {};
  }
  dataImageAnswers.add(answer);
  const document = dom.document;
  if (!askedForDataImages && document) {
    askedForDataImages = true;
    const settle = (allowed: boolean) => {
      dataImages = allowed;
      const answers = [...dataImageAnswers];
      dataImageAnswers.clear();
      for (const each of answers) each(allowed);
    };
    const probe = document.createElement('img');
    probe.onload = () => settle(true);
    probe.onerror = () => settle(false);
    probe.src = PIXEL;
  }
  return () => {
    dataImageAnswers.delete(answer);
  };
}

/** What the page answered about `data:` images, null until it has. */
export function dataImagesAllowed(): boolean | null {
  return dataImages;
}

/**
 * Adds a lens filter that reads the displacement map `draw` returns, or reuses
 * the one already in the page under `key`. `scale` is the map's
 * feDisplacementMap scale (`LensMap.scale`). Any outline can be a lens this
 * way, such as several pieces of glass merged into one. `color` is what the
 * filter does to the colours after the lens. Returns null where the page
 * cannot hold the filter (no document, no canvas) or refuses `data:` images.
 *
 * A filter is never changed once it is in the page: other values make another
 * filter with another id, which is what the copies of the mirror route rely on.
 */
export function acquireMapFilter(
  key: string,
  draw: () => LensMap,
  scale: number,
  dispersion: number,
  color: LensFilterColor = {}
): LensFilterHandle | null {
  const filterKey = `${key}_${dispersion}_${colorKey(color)}`;
  const id = `rnblur-lens-${filterId(filterKey)}`;
  // A map the page refuses to load would bend nothing and shift everything.
  if (dataImages === false) return null;
  let entry = filters.get(filterKey);
  if (!entry || !entry.element.parentNode) {
    const parent = filterHost();
    if (!parent) return null;
    const url = mapUrl(key, draw);
    if (url === null) return null;
    entry = {
      element: buildFilter(parent, id, url, scale, dispersion, color),
      users: 0,
    };
    filters.set(filterKey, entry);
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
      if (filters.get(filterKey) === held) filters.delete(filterKey);
    },
  };
}

/**
 * Adds the lens filter for a rounded rectangle of glass to the page, or reuses
 * the one already there. Returns null where the page cannot hold it.
 */
export function acquireLensFilter(
  spec: LensFilterSpec
): LensFilterHandle | null {
  if (spec.shape.width < 1 || spec.shape.height < 1) return null;
  const optics = fitOptics(spec.shape, spec.optics);
  const pad = spec.pad ?? 0;
  return acquireMapFilter(
    lensKey(spec.shape, optics, pad),
    () => lensMap(spec.shape, optics, pad),
    lensScale(optics.depth),
    spec.dispersion,
    { frost: spec.frost, tone: spec.tone, tint: spec.tint }
  );
}
