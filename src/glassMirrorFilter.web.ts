/**
 * The SVG filters the glass mirror adds to the page: one that makes the
 * blurred edge of a copy solid again, and versions of the lens filter for a
 * copy drawn smaller than the glass.
 */
import { SVG_NS } from './glassDom.web';
import { ELEMENT_NODE, page } from './glassMirrorDom.web';
import type { MirrorElement } from './glassMirrorDom.web';

/** The id of the filter that makes the blurred edge of a mirror solid again. */
export const MIRROR_SOLID_FILTER = 'rnblur-mirror-solid';

let defs: MirrorElement | null = null;
let users = 0;

function build(
  parent: MirrorElement,
  name: string,
  attributes: Record<string, string>
): MirrorElement {
  const element = page.document!.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, value);
  }
  return parent.appendChild(element);
}

/** The hidden <svg> that holds the mirror's filters, with the solid-edge filter in it. */
function filterHost(): MirrorElement | null {
  const document = page.document;
  if (!document?.body) return null;
  if (defs && defs.parentNode) return defs;
  const svg = build(document.body, 'svg', {
    'aria-hidden': 'true',
    'width': '0',
    'height': '0',
    // Not display:none, which stops some browsers from resolving the filters.
    'style':
      'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none',
  });
  const filter = build(svg, 'filter', {
    'id': MIRROR_SOLID_FILTER,
    'x': '0',
    'y': '0',
    'width': '100%',
    'height': '100%',
    'color-interpolation-filters': 'sRGB',
  });
  // A blur fades the edge of the copy toward transparent. Scaling the alpha
  // back up keeps the colour, which is the blur of what is inside the edge.
  const transfer = build(filter, 'feComponentTransfer', {});
  build(transfer, 'feFuncA', { type: 'linear', slope: '8', intercept: '0' });
  defs = svg;
  return svg;
}

/** Keeps the mirror's filters in the page. Call `releaseMirrorFilters` once for every call. */
export function retainMirrorFilters(): void {
  users += 1;
  filterHost();
}

export function releaseMirrorFilters(): void {
  users = Math.max(users - 1, 0);
  if (users > 0) return;
  defs?.parentNode?.removeChild(defs);
  defs = null;
  scaled.clear();
}

// The attributes of filter primitives that are lengths in px.
const LENGTHS: Record<string, string[]> = {
  fedisplacementmap: ['scale'],
  fegaussianblur: ['stdDeviation'],
  feoffset: ['dx', 'dy'],
  femorphology: ['radius'],
  fedropshadow: ['dx', 'dy', 'stdDeviation'],
};

const divided = (value: string, by: number): string =>
  value
    .trim()
    .split(/[\s,]+/)
    .map((part) => {
      const number = Number(part);
      return Number.isFinite(number)
        ? String(Number((number / by).toFixed(4)))
        : part;
    })
    .join(' ');

interface Scaled {
  element: MirrorElement;
  users: number;
  isNew: boolean;
}

const scaled = new Map<string, Scaled>();

/** A filter in the page for a copy drawn `shrink` times smaller than the glass. */
export interface ScaledFilter {
  id: string;
  /** True until it has been in the page for a frame, which Safari needs before it draws it. */
  isNew: boolean;
  release(): void;
}

/** The result of the blur a scaled filter starts with (`acquireScaledFilter`). */
const SOFT = 'rnblur-soft';

/**
 * A version of the filter `id` for a copy of the backdrop: its px lengths
 * divided by `shrink`, for an element drawn that much smaller and scaled back
 * up, and with a blur of `blur` px of the glass in front of everything else,
 * for a filter that expects its picture blurred already. Where the lens runs
 * as a backdrop filter that blur is a CSS `blur()` before the `url()`. On a
 * copy the `url()` has to come first, since Safari draws an SVG filter that
 * follows a leading blur a few px off, so the blur moves inside. The lens map
 * needs no change: it fills whatever element the filter is on. Returns null
 * when the filter is not in the page.
 */
export function acquireScaledFilter(
  id: string,
  shrink: number,
  blur = 0
): ScaledFilter | null {
  const document = page.document as
    { getElementById?: (id: string) => MirrorElement | null } | undefined;
  const source = document?.getElementById?.(id);
  const host = filterHost();
  if (!source || !host) return null;
  const name = (value: number): string =>
    String(Number(value.toFixed(3))).replace('.', 'p');
  const soft = blur > 0 ? `-soft${name(blur)}` : '';
  const scaledId = `${id}-by${name(shrink)}${soft}`;
  let entry = scaled.get(scaledId);
  if (!entry || !entry.element.parentNode) {
    const element = source.cloneNode(true) as MirrorElement;
    element.setAttribute('id', scaledId);
    for (let node = element.firstChild; node; node = node.nextSibling) {
      if (node.nodeType !== ELEMENT_NODE) continue;
      const primitive = node as MirrorElement;
      for (const length of LENGTHS[primitive.tagName.toLowerCase()] ?? []) {
        const value = primitive.getAttribute(length);
        if (value !== null) {
          primitive.setAttribute(length, divided(value, shrink));
        }
      }
      if (blur > 0) {
        // Whatever read the picture as it came now reads the blurred one.
        for (const input of ['in', 'in2']) {
          if (primitive.getAttribute(input) === 'SourceGraphic') {
            primitive.setAttribute(input, SOFT);
          }
        }
      }
    }
    if (blur > 0) {
      const first = page.document!.createElementNS(SVG_NS, 'feGaussianBlur');
      first.setAttribute('in', 'SourceGraphic');
      first.setAttribute('stdDeviation', divided(String(blur), shrink));
      first.setAttribute('result', SOFT);
      element.insertBefore(first, element.firstChild);
    }
    host.appendChild(element);
    const added: Scaled = { element, users: 0, isNew: true };
    requestAnimationFrame(() => {
      added.isNew = false;
    });
    entry = added;
    scaled.set(scaledId, entry);
  }
  entry.users += 1;
  const held = entry;
  let released = false;
  return {
    id: scaledId,
    isNew: entry.isNew,
    release() {
      if (released) return;
      released = true;
      held.users -= 1;
      if (held.users > 0) return;
      held.element.parentNode?.removeChild(held.element);
      if (scaled.get(scaledId) === held) scaled.delete(scaledId);
    },
  };
}
