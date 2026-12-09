import { afterEach, expect, test, vi } from 'vitest';

import { copyOrSelect } from '../copy';

const node = {} as Node;

afterEach(() => vi.unstubAllGlobals());

test('copies the text when the clipboard allows it', async () => {
  const copied: string[] = [];
  const clipboard = { writeText: async (text: string) => void copied.push(text) };
  expect(await copyOrSelect('npm install x', node, clipboard, null)).toBe('Copied');
  expect(copied).toEqual(['npm install x']);
});

test('selects the command when the clipboard refuses, so a copy shortcut takes all of it', async () => {
  const selected: Node[] = [];
  const clipboard = { writeText: async () => Promise.reject(new Error('denied')) };
  const selection = { selectAllChildren: (n: Node) => void selected.push(n) };
  expect(await copyOrSelect('npm install x', node, clipboard, selection)).toBe('Selected');
  expect(selected).toEqual([node]);
});

test('selects the command when there is no clipboard at all', async () => {
  const selected: Node[] = [];
  const selection = { selectAllChildren: (n: Node) => void selected.push(n) };
  expect(await copyOrSelect('npm install x', node, undefined, selection)).toBe('Selected');
  expect(selected).toEqual([node]);
});

test('hands text that is still loading to the clipboard at once, as Safari needs', async () => {
  vi.stubGlobal('ClipboardItem', class { constructor(public data: Record<string, Promise<Blob>>) {} });
  const written: { data: Record<string, Promise<Blob>> }[] = [];
  const clipboard = {
    writeText: async () => Promise.reject(new Error('too late')),
    write: async (items: ClipboardItem[]) => void written.push(...(items as any)),
  };
  let load = (_: string) => {};
  const text = new Promise<string>((resolve) => (load = resolve));

  const result = copyOrSelect(text, node, clipboard, null);
  expect(written).toHaveLength(1);
  load('# BlurView');
  expect(await result).toBe('Copied');
  expect(await (await written[0]!.data['text/plain']!).text()).toBe('# BlurView');
});

test('copies loaded text in a browser without ClipboardItem', async () => {
  const copied: string[] = [];
  const clipboard = { writeText: async (text: string) => void copied.push(text) };
  expect(await copyOrSelect(Promise.resolve('# BlurView'), node, clipboard, null)).toBe('Copied');
  expect(copied).toEqual(['# BlurView']);
});

test('selects the page when its text fails to load', async () => {
  const selected: Node[] = [];
  const clipboard = { writeText: async () => {} };
  const selection = { selectAllChildren: (n: Node) => void selected.push(n) };
  expect(await copyOrSelect(Promise.reject(new Error('HTTP 404')), node, clipboard, selection)).toBe('Selected');
  expect(selected).toEqual([node]);
});

test('selects the page with no error when there is no clipboard and its text fails to load', async () => {
  const selected: Node[] = [];
  const selection = { selectAllChildren: (n: Node) => void selected.push(n) };
  expect(await copyOrSelect(Promise.reject(new Error('HTTP 404')), node, undefined, selection)).toBe('Selected');
  expect(selected).toEqual([node]);
});

test('selects the page with no error when the clipboard refuses and its text fails to load', async () => {
  vi.stubGlobal('ClipboardItem', class {});
  const refuse = async () => Promise.reject(new Error('denied'));
  const selection = { selectAllChildren: () => {} };
  const text = Promise.reject(new Error('HTTP 404'));
  expect(await copyOrSelect(text, node, { writeText: refuse, write: refuse }, selection)).toBe('Selected');
});
