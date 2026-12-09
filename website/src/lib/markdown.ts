import type { CompatRow, EnumRow, PropRow } from '../content/props-data/types';

const cell = (text: string) => text.replace(/\s*\n\s*/g, ' ').replaceAll('|', '\\|');
const code = (text: string) => `\`${cell(text)}\``;

function table(head: string[], rows: string[][]): string {
  return [head, head.map(() => '---'), ...rows].map((cells) => `| ${cells.join(' | ')} |`).join('\n');
}

function propsTable(rows: PropRow[]): string {
  const platforms = rows.some((row) => row.platform);
  return table(
    ['Prop', 'Type', 'Default', ...(platforms ? ['Platforms'] : []), 'Description'],
    rows.map((row) => [
      code(row.name),
      code(row.type),
      code(row.default),
      ...(platforms ? [row.platform?.join(', ') ?? 'All'] : []),
      cell(row.description),
    ])
  );
}

function enumTable(rows: EnumRow[]): string {
  return table(['Value', 'What it does'], rows.map((row) => [code(row.value), cell(row.description)]));
}

function compatTable(rows: CompatRow[]): string {
  return table(
    ['Feature', 'iOS', 'Android', 'Web'],
    rows.map((row) => [row.feature, row.ios, row.android, row.web].map(cell))
  );
}

const TABLES: Record<string, (rows: any[]) => string> = {
  PropsTable: propsTable,
  EnumTable: enumTable,
  CompatTable: compatTable,
};

function renderTable(tag: string, data: Record<string, unknown>): string {
  const [, name = '', rows = ''] = tag.match(/^<(\w+)\s+rows=\{([\s\S]*)\}\s*\/>$/) ?? [];
  const render = TABLES[name];
  if (!render) throw new Error(`No Markdown for this component: ${tag}`);
  // The expression is the page's own MDX, read at build time.
  return render(new Function(...Object.keys(data), `return (${rows});`)(...Object.values(data)));
}

/** Points links to other docs pages at their Markdown copies, and makes every site link absolute. */
function absoluteLinks(line: string, root: string): string {
  const { origin, pathname: base } = new URL(root);
  return line.replace(/\]\((\/[^)\s]*)\)/g, (_, path: string) => {
    const [, id, hash = ''] = path.match(new RegExp(`^${base}/docs/([^#/]+)/?(#.*)?$`)) ?? [];
    return id ? `](${root}/docs/${id}.md${hash})` : `](${origin}${path})`;
  });
}

/** Turns the body of a docs page from MDX into plain Markdown, and throws on anything it can't convert. */
export function mdxToMarkdown(body: string, data: Record<string, unknown>, root: string): string {
  const out: string[] = [];
  const lines = body.split('\n');
  let fence = '';

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i] ?? '';
    const [, mark = '', info = ''] = line.match(/^\s*(`{3,}|~{3,})(.*)$/) ?? [];
    if (fence) {
      if (mark.startsWith(fence) && !info.trim()) fence = '';
      out.push(line);
    } else if (mark) {
      fence = mark;
      out.push(line);
    } else if (/^import\s/.test(line)) {
      while (!/['"];?\s*$/.test(line)) {
        line = lines[++i] ?? '';
        if (!line.trim()) throw new Error(`No end for the import above line ${i + 1}`);
      }
    } else if (/^<[A-Z]/.test(line)) {
      while (!line.trimEnd().endsWith('/>') && i < lines.length - 1) line += `\n${lines[++i]}`;
      out.push(renderTable(line.trimEnd(), data));
    } else if (/<[A-Za-z/]|[{}]/.test(line.replace(/`[^`]*`/g, ''))) {
      throw new Error(`No Markdown for this line: ${line}`);
    } else {
      out.push(absoluteLinks(line, root));
    }
  }
  return out.join('\n').trim();
}
