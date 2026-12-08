// @ts-check

/** @typedef {{ type: string, tagName?: string, properties?: Record<string, unknown>, children?: Node[] }} Node */

/** @param {Node} pre */
function codeBlock(pre) {
  return {
    type: 'element',
    tagName: 'div',
    properties: { className: ['code-block'] },
    children: [
      pre,
      {
        type: 'element',
        tagName: 'button',
        properties: { type: 'button', className: ['copy-code'], dataCopyCode: '', ariaLabel: 'Copy code' },
        children: [{ type: 'text', value: 'Copy' }],
      },
    ],
  };
}

/** @param {Node} node */
function isCodeBlock(node) {
  return node.tagName === 'div' && /** @type {string[] | undefined} */ (node.properties?.className)?.includes('code-block');
}

/** @param {Node} node */
function visit(node) {
  if (!node.children || isCodeBlock(node)) return;
  node.children = node.children.map((child) => {
    if (child.type !== 'element') return child;
    if (child.tagName === 'pre') return codeBlock(child);
    if (child.tagName === 'table' && !child.properties?.dataTable) {
      child.properties = { ...child.properties, dataTable: 'markdown' };
      return { type: 'element', tagName: 'div', properties: { className: ['table-scroll'] }, children: [child] };
    }
    visit(child);
    return child;
  });
}

/** Gives every docs code block a copy button and marks Markdown tables, so both look the same on every page. */
export function rehypeDocs() {
  /** @param {Node} tree */
  return (tree) => visit(tree);
}
