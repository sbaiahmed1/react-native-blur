export const DOC_GROUPS = ['Get started', 'Guides', 'Components', 'Reference'] as const;

export type DocGroup = (typeof DOC_GROUPS)[number];

type Doc = { id: string; data: { group: string; order: number } };

const rank = (doc: Doc) => DOC_GROUPS.indexOf(doc.data.group as DocGroup);

/** The pages in sidebar order: by group, then by `order` inside the group. */
export function sortDocs<T extends Doc>(docs: T[]): T[] {
  return [...docs].sort((a, b) => rank(a) - rank(b) || a.data.order - b.data.order);
}

/** The sidebar's groups with their pages, leaving out groups with none. */
export function groupDocs<T extends Doc>(docs: T[]): { group: DocGroup; docs: T[] }[] {
  const sorted = sortDocs(docs);
  return DOC_GROUPS.map((group) => ({ group, docs: sorted.filter((d) => d.data.group === group) })).filter(
    (g) => g.docs.length > 0
  );
}

/** The pages before and after `id` in sidebar order. */
export function neighbours<T extends Doc>(docs: T[], id: string): { prev?: T; next?: T } {
  const sorted = sortDocs(docs);
  const i = sorted.findIndex((d) => d.id === id);
  if (i === -1) return { prev: undefined, next: undefined };
  return { prev: sorted[i - 1], next: sorted[i + 1] };
}
