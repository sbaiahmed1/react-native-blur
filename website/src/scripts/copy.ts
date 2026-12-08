type Clipboard = { writeText(text: string): Promise<void> };
type Selection = { selectAllChildren(node: Node): void };

/** Copies `text`, or selects `node` when the clipboard is blocked so the reader's own copy shortcut takes all of it. Returns the button's new label. */
export async function copyOrSelect(
  text: string,
  node: Node,
  clipboard: Clipboard | undefined,
  selection: Selection | null,
): Promise<'Copied' | 'Selected'> {
  try {
    if (!clipboard) throw new Error('No clipboard');
    await clipboard.writeText(text);
    return 'Copied';
  } catch {
    selection?.selectAllChildren(node);
    return 'Selected';
  }
}
