type Clipboard = { writeText(text: string): Promise<void>; write?(items: ClipboardItem[]): Promise<void> };
type Selection = { selectAllChildren(node: Node): void };

/** Safari copies only during the tap, so text that is still loading goes to the clipboard as a promise. */
async function copy(text: string | Promise<string>, clipboard: Clipboard): Promise<void> {
  if (typeof text === 'string' || !clipboard.write || typeof ClipboardItem === 'undefined') {
    return clipboard.writeText(await text);
  }
  const blob = text.then((value) => new Blob([value], { type: 'text/plain' }));
  blob.catch(() => {});
  return clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
}

/** Copies `text`, or selects `node` when the clipboard is blocked so the reader's own copy shortcut takes all of it. Returns the button's new label. */
export async function copyOrSelect(
  text: string | Promise<string>,
  node: Node,
  clipboard: Clipboard | undefined,
  selection: Selection | null,
): Promise<'Copied' | 'Selected'> {
  // A failed load already shows as Selected, also when the copy stops before reading it.
  if (typeof text !== 'string') text.catch(() => {});
  try {
    if (!clipboard) throw new Error('No clipboard');
    await copy(text, clipboard);
    return 'Copied';
  } catch {
    selection?.selectAllChildren(node);
    return 'Selected';
  }
}
