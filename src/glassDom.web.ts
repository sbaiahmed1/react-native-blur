/**
 * The few DOM types the web Liquid Glass code needs. The library compiles
 * without TypeScript's DOM lib, because the same sources build for native.
 */

export interface DomStyle {
  setProperty(name: string, value: string): void;
  removeProperty(name: string): void;
  [name: string]: unknown;
}

export interface DomRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface DomElement {
  style: DomStyle;
  clientWidth: number;
  clientHeight: number;
  clientLeft: number;
  clientTop: number;
  offsetWidth: number;
  offsetHeight: number;
  scrollLeft: number;
  scrollTop: number;
  offsetParent?: DomElement | null;
  isConnected?: boolean;
  /** 1 for an element. A document or a shadow root has another number. */
  nodeType?: number;
  parentNode: DomElement | null;
  firstChild: DomElement | null;
  compareDocumentPosition?(other: DomElement): number;
  getAnimations?(options?: { subtree?: boolean }): DomAnimation[];
  checkVisibility?(options?: Record<string, boolean>): boolean;
  setAttribute(name: string, value: string): void;
  setAttributeNS(namespace: string | null, name: string, value: string): void;
  getAttribute(name: string): string | null;
  appendChild<T extends DomElement>(child: T): T;
  removeChild(child: DomElement): void;
  contains(other: unknown): boolean;
  getBoundingClientRect(): DomRect;
  addEventListener(
    type: string,
    listener: (event: DomPointerEvent) => void,
    options?: { passive?: boolean; capture?: boolean }
  ): void;
  removeEventListener(
    type: string,
    listener: (event: DomPointerEvent) => void,
    options?: { capture?: boolean }
  ): void;
}

export interface DomAnimation {
  playState?: string;
  effect?: { target?: DomElement | null } | null;
}

export interface DomPointerEvent {
  clientX: number;
  clientY: number;
  target: unknown;
}

interface Canvas2D {
  fillStyle: unknown;
  createImageData(
    width: number,
    height: number
  ): { data: Uint8ClampedArray; width: number; height: number };
  putImageData(image: unknown, x: number, y: number): void;
  getImageData(
    x: number,
    y: number,
    width: number,
    height: number
  ): { data: Uint8ClampedArray };
  clearRect(x: number, y: number, width: number, height: number): void;
  fillRect(x: number, y: number, width: number, height: number): void;
}

export interface DomCanvas extends DomElement {
  width: number;
  height: number;
  getContext(
    type: '2d',
    options?: { willReadFrequently?: boolean }
  ): Canvas2D | null;
  toDataURL(type?: string): string;
}

export interface DomImage extends DomElement {
  onload: (() => void) | null;
  onerror: (() => void) | null;
  src: string;
}

export interface DomDocument {
  body: DomElement | null;
  /** Its `currentTime` is the time of the frame being drawn, the one frame callbacks are given. */
  timeline?: { currentTime: number | null };
  createElement(name: 'canvas'): DomCanvas;
  createElement(name: 'img'): DomImage;
  createElement(name: string): DomElement;
  createElementNS(namespace: string, name: string): DomElement;
  getElementById(id: string): DomElement | null;
}

export interface DomIntersectionObserver {
  observe(target: DomElement): void;
  disconnect(): void;
}

export interface DomResizeObserver {
  observe(target: DomElement): void;
  disconnect(): void;
}

/** One change a mutation observer tells of. */
export interface DomMutationRecord {
  type?: string;
  /** What changed: an element, or the text inside one. */
  target?: DomElement | null;
  /** The attribute that was written, for a change of one. */
  attributeName?: string | null;
}

export interface DomMutationObserver {
  observe(
    target: DomElement,
    options: {
      attributes?: boolean;
      attributeFilter?: string[];
      characterData?: boolean;
      childList?: boolean;
      subtree?: boolean;
    }
  ): void;
  disconnect(): void;
  /** The changes that were seen and not yet told of. */
  takeRecords?(): DomMutationRecord[];
}

interface DomGlobals {
  document?: DomDocument;
  navigator?: {
    userAgent?: string;
    userAgentData?: { brands?: ReadonlyArray<{ brand: string }> };
  };
  getComputedStyle?: (element: DomElement) => Record<string, string>;
  ResizeObserver?: new (callback: () => void) => DomResizeObserver;
  MutationObserver?: new (
    callback: (records?: ReadonlyArray<DomMutationRecord>) => void
  ) => DomMutationObserver;
  IntersectionObserver?: new (
    callback: () => void,
    options: {
      root: DomElement;
      rootMargin: string;
      threshold: number[];
    }
  ) => DomIntersectionObserver;
  cancelAnimationFrame?: (id: number) => void;
  addEventListener?: (
    type: string,
    listener: (event?: { target?: unknown }) => void,
    options?: { passive?: boolean; capture?: boolean }
  ) => void;
  removeEventListener?: (
    type: string,
    listener: (event?: { target?: unknown }) => void,
    options?: { capture?: boolean }
  ) => void;
  devicePixelRatio?: number;
  ImageData?: new (
    data: Uint8ClampedArray,
    width: number,
    height: number
  ) => unknown;
  CSS?: { supports?: (property: string, value: string) => boolean };
}

/** The browser globals, all of them missing during server-side rendering. */
export const dom = globalThis as unknown as DomGlobals;

export const SVG_NS = 'http://www.w3.org/2000/svg';
export const XLINK_NS = 'http://www.w3.org/1999/xlink';

/**
 * Whether a computed `transform` turns, skews or mirrors a box, so that the
 * box is no longer upright on the page, the same way round. Moving and
 * scaling leave it as it is. The lens is a filter over an upright box: the
 * browser runs it that way whatever the view's transform, so the glass of a
 * turned view is drawn flat. A half turn and a mirror image keep the box
 * upright and swap its sides, which the lens, the corners of a merged shape
 * and the light under a press would all get the wrong way round.
 */
export function turnsBox(transform: string | undefined): boolean {
  if (!transform || transform === 'none') return false;
  const cells = /^matrix(3d)?\(([^)]*)\)$/.exec(transform.trim());
  if (!cells) return true;
  const m = cells[2]!.split(',').map(Number);
  const small = (value: number | undefined) => Math.abs(value ?? 0) < 1e-3;
  const upright = (b: number | undefined, c: number | undefined) =>
    small(b) && small(c);
  // A scale below zero across or down: mirrored, or turned by half a turn.
  const swapped = (a: number | undefined, e: number | undefined) =>
    (a ?? 1) < 0 || (e ?? 1) < 0;
  if (!cells[1]) return !upright(m[1], m[2]) || swapped(m[0], m[3]);
  // A 3D matrix that leaves the page's plane as it is: no turn out of the
  // page and no perspective. Depth alone, moved or scaled, changes nothing
  // of a flat box.
  const flat =
    [2, 3, 6, 7, 8, 9, 11].every((at) => small(m[at])) &&
    small((m[15] ?? 1) - 1);
  return !flat || !upright(m[1], m[4]) || swapped(m[0], m[5]);
}

/**
 * Whether an element is turned on the page: by its own transform or by that
 * of anything it is in. `until` ends the way up, and is not looked at.
 */
export function turnedOnPage(
  element: DomElement,
  until: DomElement | null = null
): boolean {
  if (typeof dom.getComputedStyle !== 'function') return false;
  let node: DomElement | null = element;
  while (node && node !== until) {
    // Only an element has a style: the way up ends at the document.
    if (node.nodeType !== undefined && node.nodeType !== 1) break;
    // Asked of the window, not of a function taken off it.
    if (turnsBox(dom.getComputedStyle(node).transform)) return true;
    node = node.parentNode;
  }
  return false;
}
