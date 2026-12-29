import { FakeElement, FakeText, div, styleOf } from '../__fixtures__/fakeDom';
import type { MirrorElement } from '../glassMirrorDom.web';
import {
  MIRROR_ATTRIBUTE,
  MIRROR_NO_FORM,
  MirrorTooLarge,
  SCROLL_ATTRIBUTE,
  alphaOf,
  arrange,
  backdropChain,
  backdropSources,
  boxOf,
  cloneKind,
  cloneTree,
  flatTransform,
  flatten,
  grown,
  isSecret,
  paintRank,
  paintsBefore,
  reach,
  reconcile,
  sanitize,
  syncAttribute,
  syncControl,
} from '../glassMirrorTree.web';
import type { Box, CloneJob, MirrorWrite } from '../glassMirrorTree.web';

const GLASS: Box = { left: 100, top: 100, right: 300, bottom: 200 };

function job(overrides: Partial<CloneJob> = {}): CloneJob {
  return {
    styleOf,
    zone: grown(GLASS, 50),
    far: grown(GLASS, 150),
    near: GLASS,
    copies: new WeakMap(),
    stubs: new WeakMap(),
    budget: { left: 100 },
    scrolled: [],
    pictures: [],
    flat: false,
    createElement: (name) => new FakeElement(name.toUpperCase()),
    ...overrides,
  };
}

const run = (writes: MirrorWrite[]) => writes.forEach((write) => write());

describe('paint order', () => {
  const flow = paintRank({ position: 'static' });
  const positioned = paintRank({ position: 'relative', zIndex: '0' });
  const below = paintRank({ position: 'absolute', zIndex: '-1' });
  const above = paintRank({ position: 'absolute', zIndex: '5' });

  it('ranks negative z-index, the flow, positioned boxes, then positive z-index', () => {
    expect(paintsBefore(below, 9, flow, 0)).toBe(true);
    expect(paintsBefore(flow, 9, positioned, 0)).toBe(true);
    expect(paintsBefore(positioned, 9, above, 0)).toBe(true);
    expect(paintsBefore(above, 0, positioned, 9)).toBe(false);
  });

  it('falls back to the order in the document', () => {
    expect(paintsBefore(positioned, 1, positioned, 2)).toBe(true);
    expect(paintsBefore(positioned, 2, positioned, 1)).toBe(false);
  });

  it('orders by z-index before the order in the document', () => {
    const higher = paintRank({ position: 'absolute', zIndex: '9' });
    expect(paintsBefore(above, 7, higher, 1)).toBe(true);
  });

  it('paints a box that makes a stacking context with the positioned ones', () => {
    expect(paintRank({ position: 'static', opacity: '0.5' })).toEqual([2, 0]);
    expect(
      paintRank({ position: 'static', transform: 'matrix(1, 0, 0, 1, 0, 0)' })
    ).toEqual([2, 0]);
  });
});

describe('alphaOf', () => {
  it('reads the alpha of every colour syntax a computed style uses', () => {
    expect(alphaOf('rgb(20, 10, 46)')).toBe(1);
    expect(alphaOf('rgba(0, 0, 0, 0)')).toBe(0);
    expect(alphaOf('rgba(255, 255, 255, 0.24)')).toBeCloseTo(0.24);
    expect(alphaOf('rgb(0 0 0 / 50%)')).toBeCloseTo(0.5);
    expect(alphaOf('color(srgb 1 0 0 / 0.3)')).toBeCloseTo(0.3);
    expect(alphaOf('transparent')).toBe(0);
    expect(alphaOf(undefined)).toBe(0);
  });
});

describe('reach', () => {
  it('grows a box by what overflows it to the right and the bottom', () => {
    const element = div({ left: 10, top: 20, width: 100, height: 50 });
    element.scrollWidth = 130;
    element.scrollHeight = 50;
    expect(reach(element)).toEqual({
      left: 10,
      top: 20,
      right: 140,
      bottom: 70,
    });
  });
});

/** body > app > [scene, header, panel > [earlier, glass > anchor, later]] */
function page(appBackground = 'rgba(0, 0, 0, 0)') {
  const anchor = div({ left: 100, top: 100, width: 200, height: 100 });
  const glass = div({ left: 100, top: 100, width: 200, height: 100 }).add(
    anchor
  );
  const earlier = div({ left: 90, top: 90, width: 60, height: 60 });
  const later = div({ left: 110, top: 110, width: 60, height: 60 });
  const panel = div(
    { left: 0, top: 80, width: 400, height: 200 },
    {},
    { position: 'relative', zIndex: '0', backgroundColor: 'rgba(0, 0, 0, 0)' }
  ).add(earlier, glass, later);
  const scene = div(
    { left: 0, top: 0, width: 400, height: 600 },
    { id: 'scene' },
    { position: 'relative', zIndex: '0' }
  );
  const header = div(
    { left: 0, top: 0, width: 400, height: 40 },
    {},
    { position: 'relative', zIndex: '0' }
  );
  const app = div(
    { left: 0, top: 0, width: 400, height: 600 },
    {},
    { backgroundColor: appBackground }
  ).add(scene, header, panel);
  const body = new FakeElement('BODY', {}, { width: 400, height: 600 }).add(
    app
  );
  return { anchor, glass, earlier, later, panel, scene, header, app, body };
}

describe('backdropChain', () => {
  it('walks up to the body when nothing solid covers the glass', () => {
    const { anchor, glass, panel, app, body } = page();
    const chain = backdropChain(anchor, styleOf, GLASS);
    expect(chain.map((link) => link.ancestor)).toEqual([
      glass,
      panel,
      app,
      body,
    ]);
    expect(chain.map((link) => link.child)).toEqual([
      anchor,
      glass,
      panel,
      app,
    ]);
  });

  it('stops at the first ancestor whose solid background covers the glass', () => {
    const { anchor, glass, panel, app } = page('rgb(20, 10, 46)');
    const chain = backdropChain(anchor, styleOf, GLASS);
    expect(chain.map((link) => link.ancestor)).toEqual([glass, panel, app]);
  });

  it('goes on past a solid ancestor that does not cover the glass', () => {
    const { anchor, panel, body } = page();
    panel.computed = { backgroundColor: 'rgb(0, 0, 0)' };
    panel.box = { left: 0, top: 80, width: 150, height: 200 };
    const chain = backdropChain(anchor, styleOf, GLASS);
    expect(chain[chain.length - 1]!.ancestor).toBe(body);
  });
});

describe('backdropSources', () => {
  it('takes the siblings that paint before the way to the glass and reach it', () => {
    const { glass, earlier, later, panel } = page();
    const sources = backdropSources(
      { ancestor: panel, child: glass },
      styleOf,
      grown(GLASS, 50)
    );
    expect(sources).toEqual([earlier]);
    expect(sources).not.toContain(later);
  });

  it('leaves out a sibling that does not reach the glass', () => {
    const { panel, scene, header, app } = page();
    const sources = backdropSources(
      { ancestor: app, child: panel },
      styleOf,
      grown(GLASS, 50)
    );
    // The header ends at 40, more than 50 above the glass.
    expect(sources).toEqual([scene]);
    expect(sources).not.toContain(header);
  });

  it('takes a later sibling with a lower z-index, and orders by paint', () => {
    const { glass, earlier, later, panel } = page();
    glass.computed = { position: 'absolute', zIndex: '2' };
    later.computed = { position: 'absolute', zIndex: '1' };
    earlier.computed = { position: 'absolute', zIndex: '1' };
    const under = div(
      { left: 100, top: 100, width: 10, height: 10 },
      {},
      { position: 'absolute', zIndex: '-1' }
    );
    panel.add(under);
    const sources = backdropSources(
      { ancestor: panel, child: glass },
      styleOf,
      grown(GLASS, 50)
    );
    expect(sources).toEqual([under, earlier, later]);
  });

  it('never takes a script or a style sheet', () => {
    const { glass, earlier, panel } = page();
    const script = new FakeElement(
      'SCRIPT',
      {},
      { left: 100, top: 100, width: 50, height: 50 }
    );
    panel.insertBefore(script, earlier);
    const sources = backdropSources(
      { ancestor: panel, child: glass },
      styleOf,
      grown(GLASS, 50)
    );
    expect(sources).toEqual([earlier]);
  });
});

describe('sanitize', () => {
  it('drops what only the original may carry', () => {
    const element = div(
      {},
      {
        'id': 'main',
        'name': 'choice',
        'tabindex': '0',
        'onclick': 'run()',
        'data-testid': 'row',
        'autofocus': '',
        'class': 'css-1 r-abc',
        'style': 'color: red',
        'aria-label': 'Row',
        'href': '/next',
      }
    );
    sanitize(element);
    expect(element.attributes.length).toBe(4);
    expect(element.getAttribute('class')).toBe('css-1 r-abc');
    expect(element.getAttribute('style')).toBe('color: red');
    expect(element.getAttribute('href')).toBe('/next');
    expect(element.getAttribute('id')).toBeNull();
    expect(element.getAttribute('onclick')).toBeNull();
    expect(element.getAttribute('data-testid')).toBeNull();
  });

  it('goes through everything inside when asked to', () => {
    const inner = div({}, { id: 'gradient' });
    const root = div({}, { id: 'icon' }).add(div().add(inner));
    sanitize(root, true);
    expect(root.getAttribute('id')).toBeNull();
    expect(inner.getAttribute('id')).toBeNull();
  });

  it('never copies a dropped attribute when the original changes', () => {
    const source = div({}, { id: 'a', class: 'one' });
    const copy = div({}, { class: 'zero', title: 'old' });
    expect(syncAttribute(source, copy, 'id')).toBe(false);
    expect(copy.getAttribute('id')).toBeNull();
    expect(syncAttribute(source, copy, 'class')).toBe(true);
    expect(copy.getAttribute('class')).toBe('one');
    expect(syncAttribute(source, copy, 'title')).toBe(true);
    expect(copy.getAttribute('title')).toBeNull();
  });
});

describe('form controls and secrets', () => {
  const control = (tag: string, attributes: Record<string, string> = {}) =>
    new FakeElement(tag, attributes);

  it('gives every copied control a form that does not exist', () => {
    for (const tag of ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'FIELDSET']) {
      const copy = control(tag, { form: 'checkout', name: 'x' });
      sanitize(copy);
      expect(copy.getAttribute('form')).toBe(MIRROR_NO_FORM);
    }
    const plain = div({}, { class: 'row' });
    sanitize(plain);
    expect(plain.getAttribute('form')).toBeNull();
  });

  it('does so inside a copy made whole, and when the original changes', () => {
    const select = control('SELECT').add(control('OPTION'));
    const field = control('FIELDSET').add(control('INPUT'), select);
    sanitize(field, true);
    expect(field.elements[0]!.getAttribute('form')).toBe(MIRROR_NO_FORM);
    expect(select.getAttribute('form')).toBe(MIRROR_NO_FORM);
    const source = control('INPUT', { form: 'checkout' });
    expect(syncAttribute(source, field.elements[0]!, 'form')).toBe(false);
    expect(field.elements[0]!.getAttribute('form')).toBe(MIRROR_NO_FORM);
  });

  it('never copies the value attribute of a password field', () => {
    const source = control('INPUT', { type: 'password', value: 'hunter2' });
    source.type = 'password';
    const copy = control('INPUT', { type: 'password' });
    expect(syncAttribute(source, copy, 'value')).toBe(false);
    expect(copy.getAttribute('value')).toBeNull();
    // One a copy had from before the field was a secret goes too.
    copy.setAttribute('value', 'hunter2');
    expect(syncAttribute(source, copy, 'value')).toBe(false);
    expect(copy.getAttribute('value')).toBeNull();
  });

  it('leaves the copy of a file input without the file that was chosen', () => {
    const source = control('INPUT', { type: 'file' });
    source.value = 'C:\\fakepath\\photo.png';
    const copy = control('INPUT', { type: 'file' });
    // A browser throws at a file name that script sets.
    Object.defineProperty(copy, 'value', {
      get: () => '',
      set: () => {
        throw new Error('InvalidStateError');
      },
    });
    expect(() => syncControl(source, copy)).not.toThrow();
    // Any other field still takes what was typed.
    const typed = control('INPUT', { type: 'text' });
    typed.value = 'hello';
    const typedCopy = control('INPUT', { type: 'text' });
    syncControl(typed, typedCopy);
    expect(typedCopy.value).toBe('hello');
  });

  it('blanks the copy of a field that turns into a password field', () => {
    const source = control('INPUT', { type: 'text', value: 'hunter2' });
    source.type = 'text';
    source.value = 'hunter2';
    const copy = source.cloneNode(false);
    source.type = 'password';
    source.setAttribute('type', 'password');
    expect(syncAttribute(source, copy, 'type')).toBe(true);
    expect(copy.getAttribute('type')).toBe('password');
    expect(copy.getAttribute('value')).toBeNull();
    expect(copy.value).toBe('');
  });

  it('treats one-time codes and card details as secrets, other fields not', () => {
    expect(isSecret(control('INPUT', { autocomplete: 'one-time-code' }))).toBe(
      true
    );
    expect(isSecret(control('INPUT', { autocomplete: 'cc-number' }))).toBe(
      true
    );
    expect(isSecret(control('INPUT', { autocomplete: 'email' }))).toBe(false);
    expect(isSecret(control('TEXTAREA', { autocomplete: 'cc-number' }))).toBe(
      false
    );
    const source = control('INPUT', { autocomplete: 'email', value: 'a@b.c' });
    const copy = control('INPUT');
    expect(syncAttribute(source, copy, 'value')).toBe(true);
    expect(copy.getAttribute('value')).toBe('a@b.c');
  });
});

describe('cloneKind', () => {
  it('sorts elements by how they can be copied', () => {
    const kind = (tag: string) => cloneKind(new FakeElement(tag));
    expect(kind('DIV')).toBe('element');
    expect(kind('SCRIPT')).toBe('skip');
    expect(kind('AUDIO')).toBe('skip');
    expect(kind('IFRAME')).toBe('box');
    expect(kind('MY-WIDGET')).toBe('box');
    expect(kind('CANVAS')).toBe('picture');
    expect(kind('VIDEO')).toBe('picture');
    expect(kind('svg')).toBe('whole');
    expect(kind('SELECT')).toBe('whole');
  });
});

/** A list of rows 40 px tall from y = 0, each with a label inside. */
function list(rows: number) {
  const root = div(
    { left: 100, top: 0, width: 200, height: rows * 40 },
    { id: 'list' },
    { display: 'flex' }
  );
  for (let index = 0; index < rows; index++) {
    root.add(
      div(
        { left: 100, top: index * 40, width: 200, height: 40 },
        { 'class': 'row', 'data-testid': `row-${index}` },
        { display: 'flex' }
      ).add(
        div({ left: 100, top: index * 40, width: 200, height: 20 }).add(
          new FakeText(`Row ${index}`)
        )
      )
    );
  }
  return root;
}

describe('cloneTree', () => {
  it('copies what reaches the zone and holds the size of the rest', () => {
    const source = list(10);
    const state = job();
    const copy = cloneTree(source, state) as FakeElement;
    expect(copy.getAttribute('id')).toBeNull();
    expect(copy.elements).toHaveLength(10);
    // The zone runs from 50 to 250: rows 1 to 6 reach it.
    const full = copy.elements.filter((row) => row.elements.length > 0);
    expect(full).toHaveLength(6);
    expect(copy.elements[1]!.elements[0]!.children[0]).toBeInstanceOf(FakeText);
    const stub = copy.elements[9]!;
    expect(stub.elements).toHaveLength(0);
    expect(stub.getAttribute('class')).toBe('row');
    expect(stub.getAttribute('data-testid')).toBeNull();
    expect(stub.style.get('width')).toBe('200px');
    expect(stub.style.get('height')).toBe('40px');
    expect(state.stubs.has(stub)).toBe(true);
    expect(state.copies.get(source.elements[9]!)).toBe(stub);
  });

  it('keeps the content of a far child whose display cannot hold a size', () => {
    const source = list(10);
    source.elements[9]!.computed = { display: 'inline' };
    const copy = cloneTree(source, job()) as FakeElement;
    expect(copy.elements[9]!.elements).toHaveLength(1);
  });

  it('throws once the budget is spent', () => {
    expect(() => cloneTree(list(10), job({ budget: { left: 5 } }))).toThrow(
      MirrorTooLarge
    );
  });

  it('skips scripts, boxes frames and custom elements, pictures canvases', () => {
    const frame = new FakeElement(
      'IFRAME',
      { src: 'https://example.com', class: 'frame' },
      { left: 100, top: 100, width: 120, height: 80 }
    );
    const widget = new FakeElement(
      'MY-WIDGET',
      {},
      { left: 100, top: 100, width: 30, height: 30 }
    );
    const canvas = new FakeElement(
      'CANVAS',
      { class: 'chart' },
      { left: 100, top: 100, width: 64, height: 32 }
    );
    const source = div({ left: 100, top: 100, width: 200, height: 100 }).add(
      new FakeElement('SCRIPT'),
      frame,
      widget,
      canvas
    );
    const state = job();
    const copy = cloneTree(source, state) as FakeElement;
    expect(copy.elements.map((child) => child.tagName)).toEqual([
      'DIV',
      'DIV',
      'CANVAS',
    ]);
    const box = copy.elements[0]!;
    expect(box.getAttribute('src')).toBeNull();
    expect(box.getAttribute('class')).toBe('frame');
    expect(box.style.get('width')).toBe('120px');
    expect(state.pictures).toHaveLength(1);
    expect(state.pictures[0]![0]).toBe(canvas);
  });

  it('remembers what was scrolled and carries what was typed', () => {
    const input = new FakeElement(
      'INPUT',
      { name: 'q' },
      { left: 100, top: 100, width: 50, height: 20 }
    );
    input.value = 'typed';
    const secret = new FakeElement(
      'INPUT',
      { value: 'hunter2' },
      { left: 100, top: 120, width: 50, height: 20 }
    );
    secret.type = 'password';
    secret.value = 'hunter2';
    const source = div({ left: 100, top: 100, width: 200, height: 100 }).add(
      input,
      secret
    );
    source.scrollTop = 120;
    const state = job();
    const copy = cloneTree(source, state) as FakeElement;
    expect(state.scrolled).toEqual([[source, copy]]);
    expect(copy.elements[0]!.value).toBe('typed');
    expect(copy.elements[0]!.getAttribute('name')).toBeNull();
    expect(copy.elements[1]!.value).toBe('');
    expect(copy.elements[1]!.getAttribute('value')).toBeNull();
  });

  it('copies the mirror of another glass only when that glass overlaps', () => {
    const stageOf = (left: number) =>
      div({ left, top: 100, width: 50, height: 50 }).add(
        div({}, { [MIRROR_ATTRIBUTE]: '' }).add(div())
      );
    const near = stageOf(120);
    const beside = stageOf(320);
    const source = div({ left: 0, top: 0, width: 400, height: 300 }).add(
      near,
      beside
    );
    const copy = cloneTree(source, job()) as FakeElement;
    expect(copy.elements[0]!.elements).toHaveLength(1);
    expect(copy.elements[1]!.elements).toHaveLength(0);
  });
});

describe('reconcile', () => {
  it('gives a new child a copy, in place', () => {
    const source = list(3);
    const state = job();
    const copy = cloneTree(source, state) as FakeElement;
    const added = div(
      { left: 100, top: 100, width: 200, height: 40 },
      { class: 'new' }
    );
    source.insertBefore(added, source.elements[1]!);
    const writes: MirrorWrite[] = [];
    reconcile(source, copy, state, writes, false);
    expect(copy.elements).toHaveLength(3);
    run(writes);
    expect(copy.elements.map((row) => row.getAttribute('class'))).toEqual([
      'row',
      'new',
      'row',
      'row',
    ]);
  });

  it('drops the copy of a child that left', () => {
    const source = list(3);
    const state = job();
    const copy = cloneTree(source, state) as FakeElement;
    const gone = source.elements[0]!;
    source.removeChild(gone);
    state.copies.delete(gone);
    const writes: MirrorWrite[] = [];
    reconcile(source, copy, state, writes, false);
    run(writes);
    expect(copy.elements).toHaveLength(2);
  });

  it('fills an empty box that came near and empties content that went far', () => {
    const source = list(10);
    const state = job();
    const copy = cloneTree(source, state) as FakeElement;
    expect(copy.elements[9]!.elements).toHaveLength(0);
    expect(copy.elements[1]!.elements).toHaveLength(1);
    // The list scrolls up by 240 px: row 9 comes to 120, row 1 goes to -200.
    for (const row of source.elements) {
      row.box.top -= 240;
      for (const part of row.elements) part.box.top -= 240;
    }
    const writes: MirrorWrite[] = [];
    reconcile(source, copy, state, writes, true);
    run(writes);
    expect(copy.elements).toHaveLength(10);
    expect(copy.elements[9]!.elements).toHaveLength(1);
    expect(state.stubs.has(copy.elements[9]!)).toBe(false);
    expect(copy.elements[1]!.elements).toHaveLength(0);
    expect(state.stubs.has(copy.elements[1]!)).toBe(true);
    // Row 5 is at -40: outside the zone, inside the far box, so it stays.
    expect(copy.elements[5]!.elements).toHaveLength(1);
  });

  it('follows the size of an original that stays an empty box', () => {
    const source = list(10);
    const state = job();
    const copy = cloneTree(source, state) as FakeElement;
    source.elements[9]!.box.height = 64;
    const writes: MirrorWrite[] = [];
    reconcile(source, copy, state, writes, true);
    run(writes);
    expect(copy.elements[9]!.style.get('height')).toBe('64px');
  });
});

describe('arrange', () => {
  it('makes the children exactly the wanted ones, in order', () => {
    const [a, b, c, d] = [div(), div(), div(), div()];
    const parent = div().add(a, b, c);
    arrange(parent, [c, d, a]);
    expect(parent.elements).toEqual([c, d, a]);
    expect(b.parentNode).toBeNull();
  });
});

describe('flatten', () => {
  it('does nothing where copies need not stay in one layer', () => {
    const source = div(
      {},
      {},
      { overflowY: 'auto', transform: 'matrix(1, 0, 0, 1, 0, 0)' }
    );
    const copy = div();
    flatten(source, copy, job());
    expect(copy.getAttribute(SCROLL_ATTRIBUTE)).toBeNull();
    expect(copy.style.get('transform')).toBeUndefined();
  });

  it('marks a box that scrolls and writes a transform out flat', () => {
    const source = div(
      { width: 200, height: 100 },
      {},
      {
        overflowX: 'hidden',
        overflowY: 'auto',
        transform: 'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 20, 0, 1)',
      }
    );
    const copy = div();
    flatten(source, copy, job({ flat: true }));
    expect(copy.getAttribute(SCROLL_ATTRIBUTE)).toBe('');
    expect(copy.style.get('transform')).toBe('matrix(1, 0, 0, 1, 10, 20)');
    expect(copy.style.important.has('transform')).toBe(true);
  });

  it('clears the mark of a box that no longer scrolls', () => {
    const source = div({}, {}, { overflowY: 'visible' });
    const copy = div({}, { [SCROLL_ATTRIBUTE]: '' });
    flatten(source, copy, job({ flat: true }));
    expect(copy.getAttribute(SCROLL_ATTRIBUTE)).toBeNull();
  });

  it('keeps the mark of a copy of a copy', () => {
    const source = div({}, { [SCROLL_ATTRIBUTE]: '' }, { overflowY: 'hidden' });
    const copy = source.cloneNode(false) as unknown as MirrorElement;
    flatten(source, copy, job({ flat: true }));
    expect(copy.getAttribute(SCROLL_ATTRIBUTE)).toBe('');
  });

  it('reads a 2D matrix as it is and nothing as nothing', () => {
    expect(flatTransform('matrix(1, 0, 0, 1, 0, 0)')).toBe(
      'matrix(1, 0, 0, 1, 0, 0)'
    );
    expect(flatTransform('none')).toBeNull();
    expect(flatTransform(undefined)).toBeNull();
  });
});

it('boxOf turns a rect into edges', () => {
  expect(boxOf({ left: 1, top: 2, width: 3, height: 4 })).toEqual({
    left: 1,
    top: 2,
    right: 4,
    bottom: 6,
  });
});
