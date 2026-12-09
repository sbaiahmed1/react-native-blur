import { expect, test } from 'vitest';

import { llmsFull, llmsIndex, markdownCopy, type Page } from '../llms';

const ROOT = 'https://example.com/lib';
const page = (id: string, group: string, order: number, platforms?: string[]): Page => ({
  id,
  body: `About ${id}.`,
  data: { title: id.toUpperCase(), description: `The ${id} page.`, group, order, platforms },
});
const pages = [page('view', 'Components', 1, ['iOS']), page('setup', 'Get started', 1)];

test('the index lists the Markdown copies in sidebar order, under their group', () => {
  const index = llmsIndex(pages, '7', ROOT);
  expect(index).toMatch(/^# react-native-blur\n\n> /);
  expect(index).toContain('version 7');
  expect(index).toContain('## Get started\n\n- [SETUP](https://example.com/lib/docs/setup.md): The setup page.\n\n## Components');
  expect(index).not.toContain('## Guides');
  expect(index).toContain('(https://example.com/lib/llms-full.txt)');
});

test('a Markdown copy starts with a link to the index', () => {
  expect(markdownCopy(pages[0]!, {}, ROOT)).toBe(
    [
      '> All pages: [llms.txt](https://example.com/lib/llms.txt)',
      '# VIEW',
      'The view page.',
      'Web page: https://example.com/lib/docs/view/',
      'Platforms: iOS',
      'About view.\n',
    ].join('\n\n')
  );
});

test('the full file has every page in sidebar order', () => {
  const full = llmsFull(pages, {}, ROOT);
  expect(full.match(/^# .+$/gm)).toEqual(['# SETUP', '# VIEW']);
  expect(full).toContain('\n\n---\n\n');
});
