/**
 * The DOM types the glass mirror needs. The library compiles without
 * TypeScript's DOM lib, because the same sources build for native.
 */

export interface MirrorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface MirrorStyle {
  setProperty(name: string, value: string, priority?: string): void;
  removeProperty(name: string): void;
  getPropertyValue?(name: string): string;
}

/** What `getComputedStyle` returns, read by camelCase property name. */
export type ComputedStyle = Record<string, string | undefined>;

export interface MirrorNode {
  /** 1 for an element, 3 for text. */
  nodeType: number;
  parentNode: MirrorElement | null;
  nextSibling: MirrorNode | null;
  cloneNode(deep?: boolean): MirrorNode;
  /** The characters of a text node. */
  data?: string;
}

export interface MirrorAttribute {
  name: string;
  value: string;
}

export interface MirrorElement extends MirrorNode {
  tagName: string;
  style: MirrorStyle;
  firstChild: MirrorNode | null;
  attributes: { length: number; [index: number]: MirrorAttribute | undefined };
  scrollTop: number;
  scrollLeft: number;
  scrollWidth: number;
  scrollHeight: number;
  clientWidth: number;
  clientHeight: number;
  clientLeft: number;
  clientTop: number;
  offsetWidth?: number;
  offsetHeight?: number;
  isConnected?: boolean;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  appendChild<T extends MirrorNode>(child: T): T;
  insertBefore<T extends MirrorNode>(child: T, before: MirrorNode | null): T;
  removeChild(child: MirrorNode): void;
  contains(other: unknown): boolean;
  getBoundingClientRect(): MirrorRect;
}

/** A form control, for the state `cloneNode` and attributes do not carry. */
export interface MirrorControl extends MirrorElement {
  value?: string;
  checked?: boolean;
  type?: string;
}

/** A `<canvas>`, or a `<video>` drawn into one. */
export interface MirrorCanvas extends MirrorElement {
  width: number;
  height: number;
  videoWidth?: number;
  videoHeight?: number;
  getContext(type: '2d'): {
    clearRect(x: number, y: number, width: number, height: number): void;
    drawImage(
      source: unknown,
      x: number,
      y: number,
      width: number,
      height: number
    ): void;
  } | null;
}

export interface MirrorMutation {
  type: 'attributes' | 'characterData' | 'childList';
  target: MirrorNode;
  attributeName: string | null;
  removedNodes: { length: number; [index: number]: MirrorNode | undefined };
}

export interface MirrorMutationObserver {
  observe(
    target: MirrorNode,
    options: {
      subtree?: boolean;
      childList?: boolean;
      attributes?: boolean;
      characterData?: boolean;
      attributeFilter?: string[];
    }
  ): void;
  disconnect(): void;
  takeRecords(): MirrorMutation[];
}

export interface MirrorSizeObserver {
  observe(target: MirrorElement): void;
  unobserve(target: MirrorElement): void;
  disconnect(): void;
}

export interface MirrorEvent {
  target: unknown;
}

type Listener = (event: MirrorEvent) => void;
type ListenerOptions = { capture?: boolean; passive?: boolean };

/** A CSS animation, a CSS transition or a script animation that is running or holding its last frame. */
export interface MirrorAnimation {
  playState: string;
  effect: {
    target?: MirrorElement | null;
    pseudoElement?: string | null;
    getKeyframes?: () => Array<Record<string, unknown>>;
  } | null;
}

export interface MirrorDocument {
  body: MirrorElement | null;
  documentElement: MirrorElement | null;
  getAnimations?: () => MirrorAnimation[];
  createElement(name: string): MirrorElement;
  createElementNS(namespace: string, name: string): MirrorElement;
  addEventListener(
    type: string,
    listener: Listener,
    options?: ListenerOptions
  ): void;
  removeEventListener(
    type: string,
    listener: Listener,
    options?: ListenerOptions
  ): void;
}

export interface MirrorGlobals {
  document?: MirrorDocument;
  innerWidth?: number;
  innerHeight?: number;
  getComputedStyle?: (element: MirrorElement) => ComputedStyle;
  requestAnimationFrame?: (callback: () => void) => number;
  cancelAnimationFrame?: (handle: number) => void;
  setTimeout: (callback: () => void, delay: number) => unknown;
  clearTimeout: (handle: never) => void;
  addEventListener?: (
    type: string,
    listener: Listener,
    options?: ListenerOptions
  ) => void;
  removeEventListener?: (
    type: string,
    listener: Listener,
    options?: ListenerOptions
  ) => void;
  MutationObserver?: new (
    callback: (records: MirrorMutation[]) => void
  ) => MirrorMutationObserver;
  ResizeObserver?: new (callback: () => void) => MirrorSizeObserver;
  IntersectionObserver?: new (
    callback: (entries: Array<{ isIntersecting: boolean }>) => void,
    options?: { rootMargin?: string }
  ) => MirrorSizeObserver;
  HTMLElement?: { prototype: object };
}

/** The browser globals, all of them missing during server-side rendering. */
export const page = globalThis as unknown as MirrorGlobals;

export const ELEMENT_NODE = 1;
export const TEXT_NODE = 3;
