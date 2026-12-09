import { groupDocs, sortDocs } from './docs-order';
import { mdxToMarkdown } from './markdown';

export const SITE_DESCRIPTION =
  'Native blur, progressive blur, vibrancy and Liquid Glass for React Native, on iOS, Android and the web.';

export interface Page {
  id: string;
  body?: string;
  data: { title: string; description: string; group: string; order: number; platforms?: string[] };
}

type Tables = Record<string, unknown>;

/** One docs page as Markdown, under its title, web address and platforms. */
function pageMarkdown(page: Page, tables: Tables, root: string): string {
  const { title, description, platforms } = page.data;
  return [
    `# ${title}`,
    description,
    `Web page: ${root}/docs/${page.id}/`,
    ...(platforms ? [`Platforms: ${platforms.join(', ')}`] : []),
    mdxToMarkdown(page.body ?? '', tables, root),
  ].join('\n\n');
}

/** The Markdown copy of a docs page. It starts with a link to the index, since a copy has no sidebar. */
export function markdownCopy(page: Page, tables: Tables, root: string): string {
  return `> All pages: [llms.txt](${root}/llms.txt)\n\n${pageMarkdown(page, tables, root)}\n`;
}

/** The index of the docs for AI agents, as described at llmstxt.org. */
export function llmsIndex(pages: Page[], version: string, root: string): string {
  const groups = groupDocs(pages).map(({ group, docs }) =>
    [`## ${group}`, docs.map((p) => `- [${p.data.title}](${root}/docs/${p.id}.md): ${p.data.description}`).join('\n')].join('\n\n')
  );
  return [
    '# react-native-blur',
    `> ${SITE_DESCRIPTION}`,
    `These pages cover version ${version} of the \`@sbaiahmed1/react-native-blur\` package.`,
    ...groups,
    '## Optional',
    [
      `- [Every page in one file](${root}/llms-full.txt): the pages above, in the same order.`,
      '- [Source code](https://github.com/sbaiahmed1/react-native-blur): the library, the example app and the issues.',
    ].join('\n') + '\n',
  ].join('\n\n');
}

/** Every docs page in one file, in sidebar order. */
export function llmsFull(pages: Page[], tables: Tables, root: string): string {
  return `${sortDocs(pages)
    .map((page) => pageMarkdown(page, tables, root))
    .join('\n\n---\n\n')}\n`;
}
