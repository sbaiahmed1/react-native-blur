/**
 * A DOM small enough to read in one sitting, for the tests of the glass
 * mirror. It lays nothing out: every element is given its box, and its
 * computed style is the object in `computed`.
 */
import type {
  ComputedStyle,
  MirrorElement,
  MirrorNode,
  MirrorRect,
} from '../glassMirrorDom.web';

export class FakeStyle {
  values = new Map<string, string>();
  important = new Set<string>();
  setProperty(name: string, value: string, priority?: string): void {
    this.values.set(name, value);
    if (priority === 'important') this.important.add(name);
    else this.important.delete(name);
  }
  removeProperty(name: string): void {
    this.values.delete(name);
    this.important.delete(name);
  }
  getPropertyValue(name: string): string {
    return this.values.get(name) ?? '';
  }
  get(name: string): string | undefined {
    return this.values.get(name);
  }
}

export class FakeText implements MirrorNode {
  nodeType = 3;
  parentNode: FakeElement | null = null;
  constructor(public data: string) {}
  get nextSibling(): MirrorNode | null {
    return siblingAfter(this);
  }
  cloneNode(): FakeText {
    return new FakeText(this.data);
  }
}

type FakeNode = FakeElement | FakeText;

function siblingAfter(node: FakeNode): MirrorNode | null {
  const list = node.parentNode?.children ?? [];
  return list[list.indexOf(node) + 1] ?? null;
}

export interface FakeBox {
  left?: number;
  top?: number;
  width?: number;
  height?: number;
}

export class FakeElement implements MirrorElement {
  nodeType = 1;
  parentNode: FakeElement | null = null;
  children: FakeNode[] = [];
  style = new FakeStyle();
  computed: ComputedStyle = {};
  box: Required<FakeBox> = { left: 0, top: 0, width: 0, height: 0 };
  scrollTop = 0;
  scrollLeft = 0;
  scrollWidth = 0;
  scrollHeight = 0;
  clientLeft = 0;
  clientTop = 0;
  isConnected = true;
  private attrs = new Map<string, string>();
  /** Form state, which attributes do not carry. */
  value?: string;
  checked?: boolean;
  type?: string;

  constructor(
    public tagName: string,
    attributes: Record<string, string> = {},
    box: FakeBox = {},
    computed: ComputedStyle = {}
  ) {
    for (const [name, value] of Object.entries(attributes)) {
      this.attrs.set(name, value);
    }
    this.box = { ...this.box, ...box };
    this.computed = computed;
  }

  get clientWidth(): number {
    return this.box.width;
  }
  get clientHeight(): number {
    return this.box.height;
  }
  /** The size the layout gave the element, where a scale makes its rect differ. */
  laid: { width: number; height: number } | null = null;
  get offsetWidth(): number {
    return this.laid ? this.laid.width : this.box.width;
  }
  get offsetHeight(): number {
    return this.laid ? this.laid.height : this.box.height;
  }
  get firstChild(): MirrorNode | null {
    return this.children[0] ?? null;
  }
  get nextSibling(): MirrorNode | null {
    return siblingAfter(this);
  }
  get attributes(): MirrorElement['attributes'] {
    const list = Array.from(this.attrs, ([name, value]) => ({ name, value }));
    return Object.assign(list, { length: list.length });
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
  appendChild<T extends MirrorNode>(child: T): T {
    return this.insertBefore(child, null);
  }
  insertBefore<T extends MirrorNode>(child: T, before: MirrorNode | null): T {
    const node = child as unknown as FakeNode;
    node.parentNode?.removeChild(node);
    const at = before ? this.children.indexOf(before as FakeNode) : -1;
    if (at < 0) this.children.push(node);
    else this.children.splice(at, 0, node);
    node.parentNode = this;
    return child;
  }
  removeChild(child: MirrorNode): void {
    const at = this.children.indexOf(child as FakeNode);
    if (at < 0) return;
    this.children.splice(at, 1);
    (child as FakeNode).parentNode = null;
  }
  contains(other: unknown): boolean {
    for (let node = other as FakeNode | null; node; node = node.parentNode) {
      if (node === this) return true;
    }
    return false;
  }
  getBoundingClientRect(): MirrorRect {
    return { ...this.box };
  }
  /**
   * A copy as a browser lays one out once it is in the page with the classes
   * and the inline style of its original: the same box, the same computed
   * style. Where it scrolled to is not copied, as in a browser.
   */
  cloneNode(deep?: boolean): FakeElement {
    const copy = new FakeElement(
      this.tagName,
      Object.fromEntries(this.attrs),
      this.box,
      { ...this.computed }
    );
    copy.laid = this.laid ? { ...this.laid } : null;
    copy.scrollWidth = this.scrollWidth;
    copy.scrollHeight = this.scrollHeight;
    copy.clientLeft = this.clientLeft;
    copy.clientTop = this.clientTop;
    for (const [name, value] of this.style.values) {
      copy.style.setProperty(
        name,
        value,
        this.style.important.has(name) ? 'important' : undefined
      );
    }
    copy.value = this.value;
    copy.checked = this.checked;
    copy.type = this.type;
    if (deep)
      for (const child of this.children) copy.add(child.cloneNode(true));
    return copy;
  }
  /** Appends children and returns this element, to write a tree in one expression. */
  add(...nodes: FakeNode[]): this {
    for (const node of nodes) this.appendChild(node);
    return this;
  }
  /** The element children, for assertions. */
  get elements(): FakeElement[] {
    return this.children.filter(
      (node): node is FakeElement => node instanceof FakeElement
    );
  }
}

/** A `<div>` with a box, some attributes and a computed style. */
export const div = (
  box: FakeBox = {},
  attributes: Record<string, string> = {},
  computed: ComputedStyle = {}
): FakeElement => new FakeElement('DIV', attributes, box, computed);

/** `getComputedStyle` for fake elements. */
export const styleOf = (element: MirrorElement): ComputedStyle =>
  (element as FakeElement).computed;
