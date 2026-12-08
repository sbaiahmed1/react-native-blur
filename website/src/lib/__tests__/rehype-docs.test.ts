import { describe, expect, test } from 'vitest';

import { rehypeDocs } from '../rehype-docs.mjs';

type Node = { type: string; tagName?: string; properties?: Record<string, unknown>; children?: Node[]; value?: string };

const el = (tagName: string, children: Node[] = [], properties: Record<string, unknown> = {}): Node => ({
  type: 'element',
  tagName,
  properties,
  children,
});

function run(tree: Node) {
  rehypeDocs()(tree);
  return tree;
}

describe('rehypeDocs', () => {
  test('wraps a code block with a copy button after it', () => {
    const pre = el('pre', [el('code', [{ type: 'text', value: 'npm i' }])]);
    const tree = run({ type: 'root', children: [pre] });
    const wrapper = tree.children![0]!;
    expect(wrapper.tagName).toBe('div');
    expect(wrapper.properties!.className).toEqual(['code-block']);
    expect(wrapper.children![0]).toBe(pre);
    const button = wrapper.children![1]!;
    expect(button.tagName).toBe('button');
    expect(button.properties).toMatchObject({ type: 'button', dataCopyCode: '', ariaLabel: 'Copy code' });
  });

  test('marks a Markdown table and puts it in a scroll box', () => {
    const table = el('table', [el('tbody')]);
    const tree = run({ type: 'root', children: [el('section', [table])] });
    const box = tree.children![0]!.children![0]!;
    expect(box.properties!.className).toEqual(['table-scroll']);
    expect(box.children![0]!.properties!.dataTable).toBe('markdown');
  });

  test('leaves a table that already names itself alone', () => {
    const table = el('table', [], { dataTable: 'enum' });
    const tree = run({ type: 'root', children: [table] });
    expect(tree.children![0]).toBe(table);
  });

  test('wraps a code block only once when run twice', () => {
    const tree = { type: 'root', children: [el('pre')] };
    rehypeDocs()(tree);
    rehypeDocs()(tree);
    expect(tree.children[0]!.children!.filter((c) => c.tagName === 'pre')).toHaveLength(1);
    expect(tree.children[0]!.tagName).toBe('div');
  });
});
