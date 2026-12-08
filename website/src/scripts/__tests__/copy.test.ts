import { expect, test } from 'vitest';

import { copyOrSelect } from '../copy';

const node = {} as Node;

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
