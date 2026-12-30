import { FakeElement, FakeText, div, styleOf } from '../__fixtures__/fakeDom';
import type {
  MirrorElement,
  MirrorEvent,
  MirrorMutation,
} from '../glassMirrorDom.web';
import {
  MIRROR_LIMITS,
  mirrorReports,
  mirrorShrink,
  mountMirror,
} from '../glassMirror.web';
import type { MirrorHandle, MirrorState } from '../glassMirror.web';
import {
  MIRROR_SOLID_FILTER,
  acquireScaledFilter,
} from '../glassMirrorFilter.web';
import { MIRROR_ATTRIBUTE, SCROLL_ATTRIBUTE } from '../glassMirrorTree.web';

type Listener = (event: MirrorEvent) => void;

/** The browser globals the mirror reads, backed by the fake DOM. */
function install() {
  const frames: Array<() => void> = [];
  const listeners = new Map<string, Set<Listener>>();
  const observers: FakeObserver[] = [];

  class FakeObserver {
    targets: MirrorElement[] = [];
    constructor(readonly callback: (records: MirrorMutation[]) => void) {
      observers.push(this);
    }
    filters: string[][] = [];
    observe(target: MirrorElement, options?: { attributeFilter?: string[] }) {
      this.targets.push(target);
      if (options?.attributeFilter) this.filters.push(options.attributeFilter);
    }
    disconnect() {
      this.targets = [];
    }
    takeRecords(): MirrorMutation[] {
      return [];
    }
  }

  const body = new FakeElement('BODY', {}, { width: 400, height: 600 });
  const html = new FakeElement('HTML', {}, { width: 400, height: 600 }).add(
    body
  );
  const find = (root: FakeElement, id: string): FakeElement | null => {
    if (root.getAttribute('id') === id) return root;
    for (const child of root.elements) {
      const found = find(child, id);
      if (found) return found;
    }
    return null;
  };
  const draws = { count: 0 };
  const document = {
    body,
    documentElement: html,
    createElement: (name: string) => {
      const element = new FakeElement(name.toUpperCase());
      if (name === 'canvas') {
        Object.assign(element, {
          getContext: () => ({
            clearRect() {},
            drawImage() {
              draws.count += 1;
            },
          }),
        });
      }
      return element;
    },
    createElementNS: (_: string, name: string) => new FakeElement(name),
    getElementById: (id: string) => find(html, id),
    getAnimations: () => [],
    addEventListener(type: string, listener: Listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: Listener) {
      listeners.get(type)?.delete(listener);
    },
  };
  const globals = globalThis as Record<string, unknown>;
  const names = [
    'document',
    'getComputedStyle',
    'MutationObserver',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'setTimeout',
    'clearTimeout',
  ];
  const before = names.map((name) => globals[name]);
  globals.document = document;
  globals.getComputedStyle = styleOf;
  globals.MutationObserver = FakeObserver;
  globals.requestAnimationFrame = (callback: () => void) =>
    frames.push(callback);
  globals.cancelAnimationFrame = () => frames.splice(0);

  // The engine tells a burst from quiet by the clock: the tests move it.
  let time = 1000000;
  const timers = new Map<number, { at: number; run: () => void }>();
  let lastTimer = 0;
  globals.setTimeout = (run: () => void, ms = 0) => {
    lastTimer += 1;
    timers.set(lastTimer, { at: time + ms, run });
    return lastTimer;
  };
  globals.clearTimeout = (id: number) => timers.delete(id);
  const now = jest.spyOn(Date, 'now').mockImplementation(() => time);
  const precise = jest
    .spyOn(globalThis.performance, 'now')
    .mockImplementation(() => time);

  return {
    body,
    listeners,
    observers,
    draws,
    /** How many frames are waiting to run. */
    waiting: () => frames.length,
    /** Lets `ms` pass, running the timers and frames that fall due, a frame every 16 ms. */
    wait(ms: number) {
      for (let passed = 0; passed < ms; passed += 16) {
        time += 16;
        for (const [id, timer] of [...timers]) {
          if (timer.at > time) continue;
          timers.delete(id);
          timer.run();
        }
        for (const frame of frames.splice(0)) frame();
      }
    },
    /** Runs the frames that are waiting, and the ones they ask for, a few times over. */
    flush(rounds = 3) {
      for (let round = 0; round < rounds; round++) {
        for (const frame of frames.splice(0)) frame();
      }
    },
    send(type: string, target: unknown) {
      for (const listener of listeners.get(type) ?? []) listener({ target });
    },
    mutate(records: Array<Partial<MirrorMutation>>) {
      for (const observer of observers) {
        observer.callback(
          records.map((record) => ({
            attributeName: null,
            removedNodes: { length: 0 },
            ...record,
          })) as MirrorMutation[]
        );
      }
    },
    restore() {
      now.mockRestore();
      precise.mockRestore();
      names.forEach((name, index) => {
        if (before[index] === undefined) delete globals[name];
        else globals[name] = before[index];
      });
    },
  };
}

/** body > app > [scroller > content > rows, glass > anchor > host] */
function scene(body: FakeElement) {
  const rows = Array.from({ length: 6 }, (_, index) =>
    div(
      { left: 0, top: index * 100, width: 400, height: 100 },
      { 'class': 'row', 'data-testid': `row-${index}` },
      { display: 'flex', position: 'relative', zIndex: '0' }
    ).add(div().add(new FakeText(`Row ${index}`)))
  );
  const content = div(
    { left: 0, top: 0, width: 400, height: 600 },
    {},
    { display: 'flex', position: 'relative', zIndex: '0' }
  ).add(...rows);
  const scroller = div(
    { left: 0, top: 0, width: 400, height: 300 },
    { id: 'scroller', class: 'scroll' },
    { position: 'relative', zIndex: '0', overflowY: 'auto', display: 'flex' }
  ).add(content);
  const host = div({ left: 50, top: 100, width: 200, height: 60 });
  const anchor = div({ left: 50, top: 100, width: 200, height: 60 }).add(host);
  const glass = div(
    { left: 50, top: 100, width: 200, height: 60 },
    {},
    { position: 'absolute', zIndex: '0' }
  ).add(anchor);
  const app = div(
    { left: 0, top: 0, width: 400, height: 300 },
    {},
    { backgroundColor: 'rgb(20, 10, 46)', overflowY: 'hidden' }
  ).add(scroller, glass);
  body.add(app);
  return { rows, content, scroller, host, anchor, glass, app };
}

describe('mountMirror', () => {
  let page: ReturnType<typeof install>;
  let mounted: MirrorHandle[] = [];
  const zone = MIRROR_LIMITS.zone;

  beforeEach(() => {
    page = install();
    MIRROR_LIMITS.zone = 60;
  });

  afterEach(() => {
    // The engine keeps its mirrors and its pending frame between tests.
    for (const mirror of mounted) mirror.destroy();
    mounted = [];
    MIRROR_LIMITS.zone = zone;
    page.restore();
  });

  const mount = () => {
    const tree = scene(page.body);
    const states: MirrorState[] = [];
    const mirror = mountMirror(tree.anchor, tree.host, (state) =>
      states.push(state)
    )!;
    mounted.push(mirror);
    page.flush();
    const stage = tree.host.elements[0]!;
    // stage > [backing, layer of app > [copy of scroller, layer of glass]]
    const appLayer = stage?.elements[1];
    const copy = appLayer?.elements[0];
    return { ...tree, states, mirror, stage, appLayer, copy };
  };

  it('copies what is behind the glass into the host, nothing else', () => {
    const { states, stage, appLayer, copy, scroller, glass } = mount();
    expect(states).toEqual(['live']);
    expect(stage.getAttribute(MIRROR_ATTRIBUTE)).toBe('');
    expect(stage.getAttribute('inert')).toBe('');
    expect(stage.getAttribute('aria-hidden')).toBe('true');
    // The chain stops at the app, whose solid background covers the glass.
    expect(appLayer!.style.get('background-color')).toBe('rgb(20, 10, 46)');
    expect(appLayer!.style.get('overflow')).toBe('hidden');
    expect(appLayer!.elements).toHaveLength(2);
    expect(copy!.getAttribute('class')).toBe('scroll');
    expect(copy!.getAttribute('id')).toBeNull();
    expect(copy!.getAttribute(SCROLL_ATTRIBUTE)).toBe('');
    // The glass is not behind itself.
    const glassLayer = appLayer!.elements[1]!;
    expect(glassLayer.elements).toHaveLength(0);
    expect(scroller.contains(glass)).toBe(false);
    expect(mirrorReports()).toEqual([
      expect.objectContaining({ state: 'live', layers: 2, roots: 1 }),
    ]);
  });

  it('holds each copy where its original is', () => {
    const { appLayer, copy } = mount();
    // The glass is at 50, 100 and the app at 0, 0.
    expect(appLayer!.style.get('transform')).toBe('translate(-50px, -100px)');
    expect(copy!.style.get('left')).toBe('0px');
    expect(copy!.style.get('top')).toBe('0px');
    expect(copy!.style.get('width')).toBe('400px');
    expect(copy!.style.get('position')).toBe('absolute');
  });

  it('copies rows near the glass and keeps the rest as empty boxes', () => {
    const { copy } = mount();
    const rows = copy!.elements[0]!.elements;
    expect(rows).toHaveLength(6);
    // The zone runs from 40 to 220: rows 0 to 2 reach it.
    expect(rows.map((row) => row.elements.length)).toEqual([1, 1, 1, 0, 0, 0]);
    expect(rows[5]!.style.get('height')).toBe('100px');
    expect(rows[0]!.getAttribute('data-testid')).toBeNull();
  });

  it('gives the stage new boxes when a copy changes, for WebKit', () => {
    const { anchor, scroller, stage } = mount();
    page.wait(1000);
    const display = () => stage.style.get('display');
    const seen = [display()];
    const isNew = () => {
      seen.push(display());
      return seen[seen.length - 1] !== seen[seen.length - 2];
    };
    page.wait(1000);
    expect(isNew()).toBe(false);

    // The page scrolls behind a glass that stays.
    scroller.scrollTop = 30;
    page.send('scroll', scroller);
    page.wait(300);
    expect(isNew()).toBe(true);
    page.wait(1000);
    seen.push(display());

    // The glass moves.
    anchor.box = { left: 50, top: 90, width: 200, height: 60 };
    page.send('pointerdown', anchor);
    page.wait(300);
    expect(isNew()).toBe(true);
  });

  it('hides its copy while the page scrolls in WebKit, and catches up after', () => {
    const { copy, scroller, states } = mount();
    page.wait(1000);
    states.length = 0;
    for (const top of [10, 20, 30]) {
      scroller.scrollTop = top;
      page.send('scroll', scroller);
      page.wait(50);
    }
    // Still scrolling: hidden once, and not brought back between two events.
    expect(states).toEqual(['paused']);
    page.wait(300);
    expect(states).toEqual(['paused', 'live']);
    expect(copy!.scrollTop).toBe(30);
  });

  it('keeps its copy while a box scrolls far from the glass in WebKit', () => {
    const { app, scroller, states } = mount();
    const ticker = div(
      { left: 0, top: 500, width: 400, height: 40 },
      {},
      { overflowX: 'auto' }
    );
    app.add(ticker);
    page.wait(1000);
    states.length = 0;
    page.send('scroll', ticker);
    page.wait(50);
    expect(states).toEqual([]);
    // Nor does it hold back the copy after a scroll that does count.
    page.send('scroll', scroller);
    for (let turn = 0; turn < 20; turn++) {
      ticker.scrollLeft += 5;
      page.send('scroll', ticker);
      page.wait(32);
    }
    expect(states).toEqual(['paused', 'live']);
    const tree = scene(page.body);
    const seen: MirrorState[] = [];
    const late = mountMirror(tree.anchor, tree.host, (state) =>
      seen.push(state)
    )!;
    mounted.push(late);
    late.prime();
    expect(seen).toEqual(['live']);
  });

  it('keeps its copy when the glass scrolls together with all that is behind it', () => {
    const { app, states } = mount();
    page.wait(1000);
    states.length = 0;
    // The app is solid and covers the glass, and the document moves both.
    page.send('scroll', { nodeType: 9 });
    page.send('scroll', page.body);
    page.wait(300);
    expect(states).toEqual([]);
    app.computed.backgroundColor = 'rgba(0, 0, 0, 0)';
    page.mutate([{ type: 'attributes', target: app, attributeName: 'style' }]);
    page.wait(1000);
    page.send('scroll', { nodeType: 9 });
    page.wait(16);
    expect(states).toEqual(['paused']);
  });

  it.each(['sticky', 'fixed'])(
    'blurs the page while a document moves the glass over a %s backdrop',
    (position) => {
      const { app, scroller, states } = mount();
      scroller.computed.position = position;
      page.mutate([
        { type: 'attributes', target: app, attributeName: 'class' },
      ]);
      page.wait(1000);
      states.length = 0;
      page.send('scroll', { nodeType: 9 });
      page.wait(1000);
      expect(states).toEqual(['paused', 'live']);
    }
  );

  it('keeps its copy again once the sticky backdrop has gone', () => {
    const { app, scroller, states } = mount();
    const restyle = () => {
      page.mutate([
        { type: 'attributes', target: app, attributeName: 'class' },
      ]);
      page.wait(1000);
    };
    scroller.computed.position = 'sticky';
    restyle();
    scroller.computed.position = 'relative';
    // A page that is not solid adds a layer, and all is copied again.
    app.computed.backgroundColor = 'rgba(0, 0, 0, 0)';
    restyle();
    app.computed.backgroundColor = 'rgb(20, 10, 46)';
    restyle();
    states.length = 0;
    page.send('scroll', { nodeType: 9 });
    page.wait(300);
    expect(states).toEqual([]);
  });

  it('reads the layout for every glass before one of them changes the page', () => {
    const order: string[] = [];
    const { app, scroller, anchor, host } = scene(page.body);
    const box = { left: 50, top: 200, width: 200, height: 60 };
    const secondHost = div(box);
    const secondAnchor = div(box).add(secondHost);
    app.add(
      div(box, {}, { position: 'absolute', zIndex: '0' }).add(secondAnchor)
    );
    for (const [layer, inner] of [
      [anchor, host],
      [secondAnchor, secondHost],
    ] as const) {
      const mirror = mountMirror(layer, inner, (state) => {
        if (state === 'paused') order.push('write');
      })!;
      mounted.push(mirror);
      mirror.prime();
      const read = layer.getBoundingClientRect.bind(layer);
      layer.getBoundingClientRect = () => {
        order.push('read');
        return read();
      };
    }
    page.wait(1000);
    order.length = 0;
    page.send('scroll', scroller);
    expect(order).toEqual(['read', 'read', 'write', 'write']);
  });

  it('does not take the scroll of its own copy for one of the page in WebKit', () => {
    const { copy, states } = mount();
    page.wait(1000);
    states.length = 0;
    page.send('scroll', copy);
    page.wait(300);
    expect(states).toEqual([]);
  });

  it('gives the stage new boxes for a text and an attribute, for WebKit', () => {
    const { rows, stage } = mount();
    page.wait(1000);
    let before = stage.style.get('display');
    const text = rows[1]!.elements[0]!.children[0] as FakeText;
    text.data = 'Changed';
    page.mutate([{ type: 'characterData', target: text }]);
    page.wait(16);
    expect(stage.style.get('display')).not.toBe(before);
    page.wait(1000);
    before = stage.style.get('display');
    rows[1]!.setAttribute('title', 'Changed');
    page.mutate([
      { type: 'attributes', target: rows[1]!, attributeName: 'title' },
    ]);
    page.wait(16);
    expect(stage.style.get('display')).not.toBe(before);
  });

  it('keeps the held layout of a root in line with its original', () => {
    const { app, copy, scroller } = mount();
    scroller.computed.flexDirection = 'column';
    const turn = () => {
      page.mutate([
        { type: 'attributes', target: app, attributeName: 'class' },
      ]);
      page.wait(1000);
    };
    turn();
    expect(copy!.style.get('flex-direction')).toBe('column');
    scroller.computed.flexDirection = 'row';
    turn();
    expect(copy!.style.get('flex-direction')).toBe('row');
  });

  it('leaves no pause behind when the glass goes', () => {
    const { mirror, scroller, states } = mount();
    page.send('scroll', scroller);
    expect(states).toEqual(['live', 'paused']);
    mirror.destroy();
    page.wait(1000);
    expect(states).toEqual(['live', 'paused']);
  });

  it('waits for the end of a scroll to show a glass that mounts during it', () => {
    const { scroller } = mount();
    page.wait(1000);
    scroller.scrollTop = 30;
    page.send('scroll', scroller);
    const tree = scene(page.body);
    const states: MirrorState[] = [];
    const mirror = mountMirror(tree.anchor, tree.host, (state) =>
      states.push(state)
    )!;
    mounted.push(mirror);
    mirror.prime();
    expect(states).not.toContain('live');
    page.wait(300);
    expect(states[states.length - 1]).toBe('live');
  });

  it('keeps an empty box out of a layer of its own', () => {
    const tree = scene(page.body);
    // Row 4 is far from the glass, and a ScrollView has translateZ(0).
    const far = tree.rows[4]!;
    far.computed.transform = 'matrix(1, 0, 0, 1, 0, 0)';
    far.computed.overflowX = 'auto';
    const mirror = mountMirror(tree.anchor, tree.host, () => {})!;
    mounted.push(mirror);
    mirror.prime();
    const all: FakeElement[] = [];
    const walk = (element: FakeElement) => {
      all.push(element);
      element.elements.forEach(walk);
    };
    walk(tree.host);
    const box = all.find(
      (element) =>
        element.getAttribute('class') === 'row' &&
        element.getAttribute(SCROLL_ATTRIBUTE) !== null
    );
    expect(box?.elements).toHaveLength(0);
    expect(box?.style.get('transform')).toBe('matrix(1, 0, 0, 1, 0, 0)');
  });

  it('holds the layout of an original with an id, which its copy does not have', () => {
    const tree = scene(page.body);
    tree.scroller.setAttribute('id', 'root');
    tree.scroller.computed.display = 'flex';
    tree.scroller.computed.flexDirection = 'column';
    const mirror = mountMirror(tree.anchor, tree.host, () => {})!;
    mounted.push(mirror);
    mirror.prime();
    const html: FakeElement[] = [];
    const walk = (element: FakeElement) => {
      html.push(element);
      element.elements.forEach(walk);
    };
    walk(tree.host);
    expect(html.some((element) => element.getAttribute('id') === 'root')).toBe(
      false
    );
    expect(
      html.some(
        (element) =>
          element.style.get('display') === 'flex' &&
          element.style.get('flex-direction') === 'column'
      )
    ).toBe(true);
  });

  it('holds that layout over a class that would hide the copy', () => {
    const tree = scene(page.body);
    tree.scroller.setAttribute('id', 'root');
    tree.scroller.computed.display = 'flex';
    const priorities: unknown[] = [];
    const proto = Object.getPrototypeOf(tree.scroller.style) as {
      setProperty: (...args: unknown[]) => void;
    };
    const spy = jest.spyOn(proto, 'setProperty');
    const mirror = mountMirror(tree.anchor, tree.host, () => {})!;
    mounted.push(mirror);
    mirror.prime();
    for (const [name, value, priority] of spy.mock.calls) {
      if (name === 'display' && value === 'flex') priorities.push(priority);
    }
    spy.mockRestore();
    expect(priorities.length).toBeGreaterThan(0);
    expect(priorities.every((each) => each === 'important')).toBe(true);
  });

  it('follows an original that gets its id later', () => {
    const { copy, scroller } = mount();
    const filters = page.observers.flatMap((each) => each.filters);
    expect(filters.length).toBeGreaterThan(0);
    expect(filters.every((names) => names.includes('id'))).toBe(true);
    scroller.computed.flexDirection = 'row-reverse';
    scroller.setAttribute('id', 'late');
    page.mutate([
      { type: 'attributes', target: scroller, attributeName: 'id' },
    ]);
    page.flush();
    expect(copy!.style.get('flex-direction')).toBe('row-reverse');
    expect(copy!.getAttribute('id')).toBeNull();
  });

  it('copies a change that comes right after the first copy in Firefox', () => {
    const globals = globalThis as Record<string, unknown>;
    const before = globals.CSS;
    globals.CSS = { supports: () => true };
    try {
      const tree = scene(page.body);
      const mirror = mountMirror(tree.anchor, tree.host, () => {})!;
      mounted.push(mirror);
      mirror.prime();
      tree.rows[0]!.setAttribute('class', 'row picked');
      page.mutate([
        { type: 'attributes', target: tree.rows[0]!, attributeName: 'class' },
      ]);
      const classes: Array<string | null> = [];
      const walk = (element: FakeElement) => {
        classes.push(element.getAttribute('class'));
        element.elements.forEach(walk);
      };
      walk(tree.host);
      expect(classes).toContain('row picked');
    } finally {
      if (before === undefined) delete globals.CSS;
      else globals.CSS = before;
    }
  });

  it('follows a scroll, an attribute, text and a new child', () => {
    const { copy, scroller, content, rows } = mount();
    scroller.scrollTop = 30;
    page.send('scroll', scroller);
    page.wait(300);
    expect(copy!.scrollTop).toBe(30);

    rows[0]!.setAttribute('class', 'row picked');
    page.mutate([
      { type: 'attributes', target: rows[0]!, attributeName: 'class' },
    ]);
    page.flush();
    const copies = copy!.elements[0]!;
    expect(copies.elements[0]!.getAttribute('class')).toBe('row picked');

    const text = rows[1]!.elements[0]!.children[0] as FakeText;
    text.data = 'Changed';
    page.mutate([{ type: 'characterData', target: text }]);
    const label = copies.elements[1]!.elements[0]!.children[0] as FakeText;
    expect(label.data).toBe('Changed');

    const added = div(
      { left: 0, top: 100, width: 400, height: 20 },
      { class: 'banner' },
      { display: 'flex' }
    );
    content.insertBefore(added, rows[1]!);
    page.mutate([{ type: 'childList', target: content }]);
    page.flush();
    expect(copies.elements[1]!.getAttribute('class')).toBe('banner');
    expect(copies.elements).toHaveLength(7);
  });

  it('finds content that a class change brought behind the glass', () => {
    const { copy, rows } = mount();
    const copies = copy!.elements[0]!;
    // Row 4 sits at 400, far from the glass: an empty box.
    expect(copies.elements[4]!.elements).toHaveLength(0);
    // A class moves it behind the glass, as a screen that is shown would.
    rows[4]!.box.top = 110;
    rows[4]!.setAttribute('class', 'row shown');
    page.mutate([
      { type: 'attributes', target: rows[4]!, attributeName: 'class' },
    ]);
    page.flush();
    expect(copies.elements[4]!.getAttribute('class')).toBe('row shown');
    expect(copies.elements[4]!.elements).toHaveLength(1);
  });

  it('looks once more when the page goes quiet after such a change', () => {
    const { copy, rows } = mount();
    const copies = copy!.elements[0]!;
    page.mutate([
      { type: 'attributes', target: rows[0]!, attributeName: 'style' },
    ]);
    page.flush();
    // The original moves with no further word, as at the end of a transition.
    rows[5]!.box.top = 120;
    page.wait(600);
    expect(copies.elements[5]!.elements).toHaveLength(1);
  });

  it('finds a hidden sibling of the way to the glass once it shows', () => {
    const { app, glass, appLayer } = mount();
    const screen = div(
      { left: 0, top: 0, width: 0, height: 0 },
      { class: 'screen hidden' },
      { position: 'relative', zIndex: '0', display: 'none' }
    ).add(div());
    app.insertBefore(screen, glass);
    page.mutate([{ type: 'childList', target: app }]);
    page.flush();
    expect(appLayer!.elements).toHaveLength(2);
    // It is shown by its style alone, and it was never a copy.
    screen.box = { left: 0, top: 0, width: 400, height: 300 };
    screen.computed = { position: 'relative', zIndex: '0', display: 'flex' };
    screen.setAttribute('class', 'screen');
    page.mutate([
      { type: 'attributes', target: screen, attributeName: 'class' },
    ]);
    page.flush();
    expect(appLayer!.elements).toHaveLength(3);
    expect(appLayer!.elements[1]!.getAttribute('class')).toBe('screen');
  });

  it('keeps drawing a canvas behind the glass while the page is idle', () => {
    const tree = scene(page.body);
    const canvas = new FakeElement(
      'CANVAS',
      {},
      { left: 60, top: 110, width: 100, height: 40 }
    );
    tree.rows[1]!.add(canvas);
    const mirror = mountMirror(tree.anchor, tree.host, () => {})!;
    mounted.push(mirror);
    page.flush();
    page.wait(2000);
    const before = page.draws.count;
    expect(before).toBeGreaterThan(0);
    page.wait(1000);
    expect(page.draws.count).toBeGreaterThan(before + 30);
    expect(page.waiting()).toBeGreaterThan(0);
  });

  it('goes quiet when nothing behind the glass can change by itself', () => {
    mount();
    page.wait(2000);
    expect(page.waiting()).toBe(0);
  });

  it('places copies in the px of a scaled ancestor', () => {
    const tree = scene(page.body);
    // The app is drawn at 0.8 of its layout: every rect shrinks toward 0, 0.
    const shrink = (element: FakeElement) => {
      element.laid = { width: element.box.width, height: element.box.height };
      element.box = {
        left: element.box.left * 0.8,
        top: element.box.top * 0.8,
        width: element.box.width * 0.8,
        height: element.box.height * 0.8,
      };
      element.elements.forEach(shrink);
    };
    shrink(tree.app);
    const mirror = mountMirror(tree.anchor, tree.host, () => {})!;
    mounted.push(mirror);
    page.flush();
    const appLayer = tree.host.elements[0]!.elements[1]!;
    // The glass is at 50, 100 of the app's own px, and the mirror sits in it.
    expect(appLayer.style.get('transform')).toBe('translate(-50px, -100px)');
    expect(appLayer.style.get('width')).toBe('400px');
    const copy = appLayer.elements[0]!;
    expect(copy.style.get('left')).toBe('0px');
    expect(copy.style.get('width')).toBe('400px');
  });

  it('keeps the backdrop its size under a glass that is pressed larger', () => {
    const tree = scene(page.body);
    for (const element of [tree.glass, tree.anchor, tree.host]) {
      element.laid = { width: 200, height: 60 };
      element.box = { left: 48, top: 99.4, width: 204, height: 61.2 };
    }
    const mirror = mountMirror(tree.anchor, tree.host, () => {})!;
    mounted.push(mirror);
    page.flush();
    const appLayer = tree.host.elements[0]!.elements[1]!;
    // Drawn 1.02 times larger with the glass, so made that much smaller.
    expect(appLayer.style.get('transform')).toBe(
      'translate(-47.059px, -97.451px) scale(0.98039)'
    );
    expect(appLayer.elements[1]!.style.get('transform')).toBe(
      'translate(48px, 99.4px) scale(1.02)'
    );
  });

  it('looks for its backdrop again when an ancestor stops being solid', () => {
    const { app } = mount();
    expect(mirrorReports()[0]!.layers).toBe(2);
    app.computed = { backgroundColor: 'rgba(0, 0, 0, 0)', overflowY: 'hidden' };
    page.mutate([{ type: 'attributes', target: app, attributeName: 'style' }]);
    page.flush();
    // Past the app now, up to the body.
    expect(mirrorReports()[0]!.layers).toBe(3);
  });

  it('looks for its backdrop again when an ancestor is restyled', () => {
    const tree = scene(page.body);
    // A child of the app that is nowhere near the glass.
    const banner = div(
      { left: 0, top: 2000, width: 400, height: 80 },
      { class: 'banner' },
      { position: 'relative', zIndex: '0' }
    );
    tree.app.insertBefore(banner, tree.glass);
    const mirror = mountMirror(tree.anchor, tree.host, () => {})!;
    mounted.push(mirror);
    page.flush();
    expect(mirrorReports()[0]!.roots).toBe(1);
    // A new class lays the app out anew, and the banner is behind the glass.
    banner.box = { ...banner.box, top: 90 };
    // What the glass writes on its own box, such as where it is pressed,
    // sends the mirror looking for nothing.
    page.mutate([
      { type: 'attributes', target: tree.glass, attributeName: 'style' },
    ]);
    page.flush();
    expect(mirrorReports()[0]!.roots).toBe(1);
    page.mutate([
      { type: 'attributes', target: tree.app, attributeName: 'class' },
    ]);
    page.flush();
    expect(mirrorReports()[0]!.roots).toBe(2);
    const appLayer = tree.host.elements[0]!.elements[1]!;
    expect(
      appLayer.elements.map((element) => element.getAttribute('class'))
    ).toContain('banner');
  });

  it('leaves no stage behind when a rebuild runs out of budget', () => {
    const { app, host, states } = mount();
    const copies = MIRROR_LIMITS.copies;
    MIRROR_LIMITS.copies = 4;
    try {
      app.computed = { backgroundColor: 'rgba(0, 0, 0, 0)' };
      page.mutate([
        { type: 'attributes', target: app, attributeName: 'style' },
      ]);
      page.flush();
      expect(states).toEqual(['live', 'failed']);
      expect(host.elements).toHaveLength(0);
    } finally {
      MIRROR_LIMITS.copies = copies;
    }
    page.wait(4000);
    expect(states).toEqual(['live', 'failed', 'live']);
    expect(host.elements).toHaveLength(1);
  });

  it('gives up at once when the pass that builds a new stage runs out of budget', () => {
    const { app, host, states, stage } = mount();
    expect(host.elements).toEqual([stage]);
    const copies = MIRROR_LIMITS.copies;
    MIRROR_LIMITS.copies = 4;
    try {
      // The backdrop now reaches past the app: a new stage, and too much for
      // the budget in the pass that builds it. The pass is told of it as of
      // a change of children, which makes it look for its backdrop again and
      // no more. A restyle would have it count every copy anyway, and this
      // is about the pass that would not.
      app.computed = { backgroundColor: 'rgba(0, 0, 0, 0)' };
      page.mutate([{ type: 'childList', target: app }]);
      page.flush(1);
      // A new stage counts every copy it gets, so there is nothing to count
      // again: the mirror gives up in that pass, and leaves no stage that is
      // half built and not in the page.
      expect(states).toEqual(['live', 'failed']);
      expect(host.elements).toHaveLength(0);
    } finally {
      MIRROR_LIMITS.copies = copies;
    }
    // With room for it again, the glass shows the new backdrop.
    page.wait(4000);
    expect(states).toEqual(['live', 'failed', 'live']);
    expect(mirrorReports()[0]!.layers).toBe(3);
    expect(host.elements).toHaveLength(1);
    expect(host.elements[0]).not.toBe(stage);
  });

  it('builds a stage again when the pass that built it broke on the way', () => {
    const { app, scroller, host, states, stage } = mount();
    expect(host.elements).toEqual([stage]);
    // The backdrop now reaches past the app, so the next pass builds a new
    // stage. On its way the page throws at it, once.
    app.computed = { backgroundColor: 'rgba(0, 0, 0, 0)' };
    const measured = scroller.getBoundingClientRect.bind(scroller);
    let thrown = false;
    scroller.getBoundingClientRect = () => {
      if (!thrown) {
        thrown = true;
        throw new Error('not now');
      }
      return measured();
    };
    page.mutate([{ type: 'childList', target: app }]);
    page.flush(1);
    expect(thrown).toBe(true);
    // The pass was dropped with what it would have put in the page. The
    // stage from before is still there.
    expect(host.elements).toEqual([stage]);
    page.flush();
    // The next one builds the stage again and puts it there, three layers
    // deep now: the mirror does not go on writing into one that never
    // reached the page.
    expect(states).toEqual(['live']);
    expect(mirrorReports()[0]!.layers).toBe(3);
    expect(host.elements).toHaveLength(1);
    expect(host.elements[0]).not.toBe(stage);
    let depth = 0;
    for (
      let layer = host.elements[0]!.elements[1];
      layer;
      layer = layer.elements[layer.elements.length - 1]
    ) {
      depth += 1;
      if (depth > 5) break;
    }
    expect(depth).toBe(3);
  });

  describe('a pass that is dropped', () => {
    let copies: number;
    beforeEach(() => {
      copies = MIRROR_LIMITS.copies;
      MIRROR_LIMITS.copies = 60;
    });
    afterEach(() => {
      MIRROR_LIMITS.copies = copies;
    });

    /** Children enough to run a budget of 60 out, in a row behind the glass. */
    const crowd = (row: FakeElement, count: number): FakeElement[] => {
      const added = Array.from({ length: count }, () =>
        div({ left: 60, top: 110, width: 10, height: 10 }, { class: 'dot' })
      );
      row.add(...added);
      return added;
    };

    it('puts a new root in the page all the same', () => {
      const { app, glass, rows, host, states } = mount();
      // Something new behind the glass, next to the way to it: a new root.
      const banner = div(
        { left: 50, top: 100, width: 200, height: 60 },
        { class: 'banner' }
      );
      app.insertBefore(banner, glass);
      // In the same pass a row gets more children than the mirror may copy.
      const dots = crowd(rows[1]!, 80);
      page.mutate([
        { type: 'childList', target: app },
        { type: 'childList', target: rows[1]! },
      ]);
      page.flush(1);
      expect(states).toEqual(['live']);
      // Most of them go again before the next pass.
      const gone = dots.slice(2);
      for (const dot of gone) rows[1]!.removeChild(dot);
      page.mutate([
        {
          type: 'childList',
          target: rows[1]!,
          removedNodes: Object.assign(gone, { length: gone.length }) as never,
        },
      ]);
      page.flush();
      expect(states).toEqual(['live']);
      // stage > [backing, layer of app > [banner, scroller, layer of glass]]
      const appLayer = host.elements[0]!.elements[1]!;
      expect(
        appLayer.elements.map((copy) => copy.getAttribute('class'))
      ).toEqual(['banner', 'scroll', null]);
      // And the row has what is left of its new children.
      const row = appLayer.elements[1]!.elements[0]!.elements[1]!;
      expect(
        row.elements.filter((copy) => copy.getAttribute('class') === 'dot')
      ).toHaveLength(2);
    });

    it('gives up when the backdrop is too much on the second count too', () => {
      const { rows, host, states } = mount();
      crowd(rows[1]!, 80);
      page.mutate([{ type: 'childList', target: rows[1]! }]);
      page.flush();
      expect(states).toEqual(['live', 'failed']);
      expect(host.elements).toHaveLength(0);
    });
  });

  describe('what is copied whole', () => {
    const chart = (paths: number) => {
      const svg = new FakeElement(
        'SVG',
        { class: 'chart' },
        { left: 60, top: 110, width: 100, height: 40 }
      );
      for (let index = 0; index < paths; index++) {
        svg.add(new FakeElement('PATH', { d: `M${index} 0` }));
      }
      return svg;
    };
    const find = (root: FakeElement, tagName: string): FakeElement[] => [
      ...(root.tagName === tagName ? [root] : []),
      ...root.elements.flatMap((child) => find(child, tagName)),
    ];
    /** A mirror over the scene with `svg` in the row behind the glass. */
    const mountWith = (svg: FakeElement) => {
      const tree = scene(page.body);
      tree.rows[1]!.add(svg);
      const states: MirrorState[] = [];
      const mirror = mountMirror(tree.anchor, tree.host, (state) =>
        states.push(state)
      )!;
      mounted.push(mirror);
      page.flush();
      return { ...tree, states };
    };

    it('is copied again when it gets a child of its own', () => {
      const svg = chart(1);
      const { host } = mountWith(svg);
      expect(find(host, 'SVG')[0]!.elements).toHaveLength(1);
      // React adds a path straight into the SVG.
      svg.add(new FakeElement('PATH', { d: 'M9 9' }));
      page.mutate([{ type: 'childList', target: svg }]);
      page.flush();
      const copies = find(host, 'SVG');
      expect(copies).toHaveLength(1);
      expect(copies[0]!.elements.map((path) => path.getAttribute('d'))).toEqual(
        ['M0 0', 'M9 9']
      );
    });

    it('is not copied again once its copy is out of the page', () => {
      const svg = chart(3);
      const { host } = mountWith(svg);
      const copy = find(host, 'SVG')[0]!;
      // The part of the copy it is in was pruned away. It keeps its parent.
      const row = copy.parentNode as FakeElement;
      (row.parentNode as FakeElement).removeChild(row);
      expect(copy.parentNode).toBe(row);
      const cloned = jest.spyOn(svg, 'cloneNode');
      const before = mirrorReports()[0]!.budget;
      svg.elements[0]!.setAttribute('d', 'M7 7');
      page.mutate([
        { type: 'attributes', target: svg.elements[0]!, attributeName: 'd' },
      ]);
      page.flush();
      expect(cloned).not.toHaveBeenCalled();
      expect(mirrorReports()[0]!.budget).toBe(before);
      cloned.mockRestore();
    });

    it('counts for all it holds, and once however often it is copied', () => {
      const svg = chart(5);
      mountWith(svg);
      const before = mirrorReports()[0]!.budget;
      // A chart that redraws itself is one chart.
      for (let turn = 0; turn < 3; turn++) {
        svg.elements[0]!.setAttribute('d', `M${turn} 1`);
        page.mutate([
          { type: 'attributes', target: svg.elements[0]!, attributeName: 'd' },
        ]);
        page.flush();
      }
      expect(mirrorReports()[0]!.budget).toBe(before);
      // One that grows counts for what it grew by.
      svg.add(new FakeElement('PATH'), new FakeElement('PATH'));
      page.mutate([{ type: 'childList', target: svg }]);
      page.flush();
      expect(mirrorReports()[0]!.budget).toBe(before - 2);
    });

    it('is refused when it holds more than the mirror may copy', () => {
      const limit = MIRROR_LIMITS.copies;
      MIRROR_LIMITS.copies = 60;
      try {
        // Sixty-one elements in one SVG, where the limit is sixty copies.
        const { states, host } = mountWith(chart(60));
        expect(states).toEqual(['failed']);
        expect(host.elements).toHaveLength(0);
      } finally {
        MIRROR_LIMITS.copies = limit;
      }
    });
  });

  it('counts the roots it keeps, as it counted them when it made them', () => {
    const { rows } = mount();
    const made = mirrorReports()[0]!.budget;
    // A class changes on a copied row: the mirror goes over every copy and
    // counts them all again. Nothing else changed, so the count is the same.
    page.mutate([
      { type: 'attributes', target: rows[1]!, attributeName: 'class' },
    ]);
    page.flush();
    expect(mirrorReports()[0]!.budget).toBe(made);
  });

  describe('a canvas or a video behind the glass', () => {
    const canvasAt = (top: number) =>
      new FakeElement('CANVAS', {}, { left: 60, top, width: 100, height: 40 });

    it('is drawn when it comes to the page after the mirror', () => {
      const { rows, app, glass } = mount();
      expect(page.draws.count).toBe(0);
      // Into an element the mirror already copies.
      rows[1]!.add(canvasAt(110));
      page.mutate([{ type: 'childList', target: rows[1]! }]);
      page.flush();
      page.wait(500);
      const inRow = page.draws.count;
      expect(inRow).toBeGreaterThan(10);
      // And next to the way to the glass, as a root of its own.
      app.insertBefore(canvasAt(100), glass);
      page.mutate([{ type: 'childList', target: app }]);
      page.flush();
      const before = page.draws.count;
      page.wait(160);
      // Ten frames, two canvases.
      expect(page.draws.count - before).toBe(20);
    });

    it('is let go when the part of the page it is in is pruned away', () => {
      const tree = scene(page.body);
      tree.rows[1]!.add(canvasAt(110));
      const mirror = mountMirror(tree.anchor, tree.host, () => {})!;
      mounted.push(mirror);
      page.flush();
      page.wait(160);
      expect(page.draws.count).toBeGreaterThan(0);
      // The list moves on by 1000 px, as if it scrolled: the row with the
      // canvas is far from the glass now, and its copy becomes an empty box.
      for (const row of tree.rows) {
        row.box.top -= 1000;
        for (const part of row.elements) part.box.top -= 1000;
      }
      page.mutate([
        { type: 'attributes', target: tree.rows[1]!, attributeName: 'class' },
      ]);
      page.flush();
      page.wait(500);
      const settled = page.draws.count;
      page.wait(1000);
      // Nothing is drawn any more, and nothing keeps the frames coming.
      expect(page.draws.count).toBe(settled);
      expect(page.waiting()).toBe(0);
    });

    it('gets the size of a video frame once the video knows it', () => {
      const tree = scene(page.body);
      const video = new FakeElement(
        'VIDEO',
        {},
        { left: 60, top: 110, width: 160, height: 90 }
      );
      // Playing, and its metadata not loaded yet.
      Object.assign(video, { paused: false, videoWidth: 0, videoHeight: 0 });
      tree.rows[1]!.add(video);
      const mirror = mountMirror(tree.anchor, tree.host, () => {})!;
      mounted.push(mirror);
      page.flush();
      const copy = (function find(root: FakeElement): FakeElement | null {
        if (root.tagName === 'CANVAS') return root;
        for (const child of root.elements) {
          const found = find(child);
          if (found) return found;
        }
        return null;
      })(tree.host) as (FakeElement & { width: number; height: number }) | null;
      expect([copy!.width, copy!.height]).toEqual([1, 1]);
      Object.assign(video, { videoWidth: 640, videoHeight: 360 });
      page.wait(64);
      expect([copy!.width, copy!.height]).toEqual([640, 360]);
    });
  });

  it('copies the backdrop at once when it is primed', () => {
    const tree = scene(page.body);
    const states: MirrorState[] = [];
    const mirror = mountMirror(tree.anchor, tree.host, (state) =>
      states.push(state)
    )!;
    mounted.push(mirror);
    // No frame has run.
    expect(states).toEqual([]);
    mirror.prime();
    expect(states).toEqual(['live']);
    expect(tree.host.elements[0]!.getAttribute(MIRROR_ATTRIBUTE)).toBe('');
    // The frame that was waiting finds nothing to do.
    page.flush();
    expect(states).toEqual(['live']);
    expect(tree.host.elements).toHaveLength(1);
  });

  it('measures only its own glass when it is primed', () => {
    const first = scene(page.body);
    const one = mountMirror(first.anchor, first.host, () => {})!;
    mounted.push(one);
    one.prime();
    page.flush();
    const reads = jest.spyOn(first.anchor, 'getBoundingClientRect');
    // Another glass comes to the page: the first is not measured again for it.
    const second = scene(page.body);
    const states: MirrorState[] = [];
    const two = mountMirror(second.anchor, second.host, (state) =>
      states.push(state)
    )!;
    mounted.push(two);
    two.prime();
    expect(states).toEqual(['live']);
    expect(reads).not.toHaveBeenCalled();
    // The pass of the next frame still looks after every mirror.
    page.flush();
    expect(reads).toHaveBeenCalled();
    reads.mockRestore();
  });

  it('makes a lens filter for a smaller copy that blurs first', () => {
    const { mirror } = mount();
    const part = (name: string, attributes: Record<string, string>) =>
      new FakeElement(name, attributes);
    const lens = part('filter', { id: 'lens-1' }).add(
      part('feImage', { href: 'data:,', result: 'map' }),
      part('feDisplacementMap', {
        in: 'SourceGraphic',
        in2: 'map',
        scale: '80',
        result: 'lens',
      }),
      part('feGaussianBlur', {
        in: 'SourceGraphic',
        stdDeviation: '17',
        result: 'frost',
      }),
      part('feComposite', { in: 'lens', in2: 'frost', operator: 'arithmetic' }),
      part('feComposite', { in2: 'SourceGraphic', operator: 'in' })
    );
    page.body.add(lens);
    const made = acquireScaledFilter('lens-1', 4, 6)!;
    const filter = page.body.elements
      .find((child) => child.tagName === 'svg')!
      .elements.find((child) => child.getAttribute('id') === made.id)!;
    const [soft, image, bend, frost, , cut] = filter.elements;
    // The blur the lens expects comes first, in px of the smaller copy.
    expect(soft!.tagName).toBe('feGaussianBlur');
    expect(soft!.getAttribute('in')).toBe('SourceGraphic');
    expect(soft!.getAttribute('stdDeviation')).toBe('1.5');
    // The map still fills the element: no geometry, same image.
    expect(image!.attributes.length).toBe(2);
    // Everything that read the picture reads the blurred one.
    expect(bend!.getAttribute('in')).toBe(soft!.getAttribute('result'));
    expect(bend!.getAttribute('scale')).toBe('20');
    expect(frost!.getAttribute('in')).toBe(soft!.getAttribute('result'));
    expect(frost!.getAttribute('stdDeviation')).toBe('4.25');
    expect(cut!.getAttribute('in2')).toBe(soft!.getAttribute('result'));
    // Other content, another id: Safari keeps what it drew for an id.
    const plain = acquireScaledFilter('lens-1', 4)!;
    const softer = acquireScaledFilter('lens-1', 4, 2.9)!;
    expect(new Set([made.id, plain.id, softer.id]).size).toBe(3);
    expect(acquireScaledFilter('lens-1', 4, 6)!.id).toBe(made.id);
    // Whoever shares it waits as well, until it has been there for a frame.
    expect(acquireScaledFilter('lens-1', 4, 6)!.isNew).toBe(true);
    page.wait(16);
    expect(acquireScaledFilter('lens-1', 4, 6)!.isNew).toBe(false);
    expect(acquireScaledFilter('missing', 4, 6)).toBeNull();
    made.release();
    mirror.destroy();
  });

  it('draws frosted glass at a pixel per px at most', () => {
    const globals = globalThis as { devicePixelRatio?: number };
    const before = globals.devicePixelRatio;
    globals.devicePixelRatio = 3;
    try {
      // A sharp picture asks for every pixel, unless it is under a frost.
      expect(mirrorShrink(0.6)).toBe(1);
      expect(mirrorShrink(0.6, true)).toBe(3);
      expect(mirrorShrink(6, true)).toBe(6);
      expect(mirrorShrink(6)).toBe(6);
    } finally {
      globals.devicePixelRatio = before;
    }
  });

  it('gives up on a backdrop past its budget, and says so', () => {
    const copies = MIRROR_LIMITS.copies;
    MIRROR_LIMITS.copies = 4;
    try {
      const { states, host } = mount();
      expect(states).toEqual(['failed']);
      expect(host.elements).toHaveLength(0);
    } finally {
      MIRROR_LIMITS.copies = copies;
    }
  });

  describe('after it gave up', () => {
    /** The timers the mirror set, in place of the real ones. */
    let timers: Array<{ run: () => void; delay: number; cleared: boolean }>;
    let set: jest.SpyInstance;
    let clear: jest.SpyInstance;

    beforeEach(() => {
      timers = [];
      set = jest
        .spyOn(globalThis, 'setTimeout')
        .mockImplementation(((run: () => void, delay: number) =>
          timers.push({ run, delay, cleared: false })) as never);
      clear = jest.spyOn(globalThis, 'clearTimeout').mockImplementation(((
        handle: number
      ) => {
        const timer = timers[handle - 1];
        if (timer) timer.cleared = true;
      }) as never);
    });

    afterEach(() => {
      set.mockRestore();
      clear.mockRestore();
    });

    /** Lets the timer that is waiting run, as the browser would after its delay. */
    const fire = () => {
      const due = timers.filter((timer) => !timer.cleared);
      expect(due).toHaveLength(1);
      due[0]!.cleared = true;
      due[0]!.run();
      page.flush();
    };

    it('looks again by itself, and waits longer each time', () => {
      const copies = MIRROR_LIMITS.copies;
      MIRROR_LIMITS.copies = 4;
      try {
        const { states, host } = mount();
        expect(states).toEqual(['failed']);
        expect(timers.map((timer) => timer.delay)).toEqual([
          MIRROR_LIMITS.retry,
        ]);
        // Nothing in the page moves. The backdrop is still too much.
        fire();
        expect(states).toEqual(['failed']);
        expect(timers[timers.length - 1]!.delay).toBe(2 * MIRROR_LIMITS.retry);
        // Now it is not: a list that was loading has its rows.
        MIRROR_LIMITS.copies = copies;
        fire();
        expect(states).toEqual(['failed', 'live']);
        expect(host.elements).toHaveLength(1);
        // Nothing is left waiting.
        expect(timers.filter((timer) => !timer.cleared)).toHaveLength(0);
      } finally {
        MIRROR_LIMITS.copies = copies;
      }
    });

    it('stops asking by itself once the longest wait has passed', () => {
      const copies = MIRROR_LIMITS.copies;
      MIRROR_LIMITS.copies = 4;
      try {
        const { states, host } = mount();
        const delays: number[] = [];
        for (let turn = 0; turn < 12; turn++) {
          const due = timers.filter((timer) => !timer.cleared);
          if (due.length === 0) break;
          delays.push(due[0]!.delay);
          fire();
        }
        // Six tries, each after twice the wait, and then no timer at all.
        expect(delays).toEqual(
          [1, 2, 4, 8, 16, 32].map((times) => times * MIRROR_LIMITS.retry)
        );
        expect(states).toEqual(['failed']);
        // The page still wakes it, once the last wait is over.
        MIRROR_LIMITS.copies = copies;
        page.wait(61000);
        page.send('scroll', page.body);
        page.flush();
        expect(states).toEqual(['failed', 'live']);
        expect(host.elements).toHaveLength(1);
      } finally {
        MIRROR_LIMITS.copies = copies;
      }
    });

    it('looks again at a glass that was too large', () => {
      const area = MIRROR_LIMITS.area;
      MIRROR_LIMITS.area = 100;
      try {
        const { states, host } = mount();
        expect(states).toEqual(['failed']);
        fire();
        // Still too large: it waits again, and no pass before that is held up.
        expect(states).toEqual(['failed']);
        expect(timers.filter((timer) => !timer.cleared)).toHaveLength(1);
        MIRROR_LIMITS.area = area;
        page.send('scroll', page.body);
        page.flush();
        expect(states).toEqual(['failed', 'live']);
        expect(host.elements).toHaveLength(1);
        // Only the end of the scroll is still waited for.
        const left = timers.filter((timer) => !timer.cleared);
        expect(left.map((timer) => timer.delay)).toEqual([MIRROR_LIMITS.rest]);
      } finally {
        MIRROR_LIMITS.area = area;
      }
    });

    it('stops waiting when it is taken away', () => {
      const copies = MIRROR_LIMITS.copies;
      MIRROR_LIMITS.copies = 4;
      try {
        const { mirror } = mount();
        expect(timers.filter((timer) => !timer.cleared)).toHaveLength(1);
        mirror.destroy();
        expect(timers.filter((timer) => !timer.cleared)).toHaveLength(0);
      } finally {
        MIRROR_LIMITS.copies = copies;
      }
    });
  });

  it('gives up on a glass past the largest area', () => {
    const area = MIRROR_LIMITS.area;
    MIRROR_LIMITS.area = 100;
    try {
      expect(mount().states).toEqual(['failed']);
    } finally {
      MIRROR_LIMITS.area = area;
    }
  });

  it('does not count the room of a frosted layer against the largest area', () => {
    const tree = scene(page.body);
    const rect = tree.anchor.getBoundingClientRect();
    const area = MIRROR_LIMITS.area;
    // The anchor itself is just over the limit, and the glass in it is not.
    MIRROR_LIMITS.area = rect.width * rect.height - 1;
    try {
      const states: MirrorState[] = [];
      const mirror = mountMirror(tree.anchor, tree.host, (state) =>
        states.push(state)
      )!;
      mounted.push(mirror);
      mirror.setRoom(8);
      page.flush();
      expect(states).toEqual(['live']);
    } finally {
      MIRROR_LIMITS.area = area;
    }
  });

  it('leaves nothing in the page when it is destroyed', () => {
    const { mirror, host } = mount();
    const count = (tag: string): number =>
      page.body.elements.filter((child) => child.tagName === tag).length;
    expect(count('svg')).toBe(1);
    expect(page.body.elements.some((child) => child.tagName === 'STYLE')).toBe(
      true
    );
    const filter = page.body.elements.find((child) => child.tagName === 'svg')!
      .elements[0]!;
    expect(filter.getAttribute('id')).toBe(MIRROR_SOLID_FILTER);

    mirror.destroy();
    expect(host.elements).toHaveLength(0);
    expect(count('svg')).toBe(0);
    expect(count('STYLE')).toBe(0);
    expect(mirrorReports()).toEqual([]);
    expect(page.observers.every((observer) => !observer.targets.length)).toBe(
      true
    );
    for (const [, set] of page.listeners) expect(set.size).toBe(0);
    // Destroying twice is harmless.
    mirror.destroy();
  });

  it('keeps its filters for as long as one mirror is left', () => {
    const first = mount();
    const second = mountMirror(first.anchor, div(), () => {})!;
    mounted.push(second);
    const svgs = (): number =>
      page.body.elements.filter((child) => child.tagName === 'svg').length;
    first.mirror.destroy();
    expect(svgs()).toBe(1);
    second.destroy();
    expect(svgs()).toBe(0);
  });
});

it('mountMirror returns null where there is no page', () => {
  expect(mountMirror({}, {}, () => {})).toBeNull();
});
