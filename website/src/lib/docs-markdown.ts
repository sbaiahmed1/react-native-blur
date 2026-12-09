import { getCollection } from 'astro:content';

import { llmsFull, llmsIndex, markdownCopy, type Page } from './llms';
import { withBase } from './paths';
import { MAJOR_VERSION } from './version';

const modules = import.meta.glob<Record<string, unknown>>('../content/props-data/*.ts', { eager: true });
const tables = Object.assign({}, ...Object.values(modules));
const root = new URL(withBase('/'), import.meta.env.SITE).href.replace(/\/$/, '');

export const docsPages = () => getCollection('docs');

const markdown = (text: string) => new Response(text, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });

export const copyResponse = (page: Page) => markdown(markdownCopy(page, tables, root));
export const indexResponse = async () => markdown(llmsIndex(await docsPages(), MAJOR_VERSION, root));
export const fullResponse = async () => markdown(llmsFull(await docsPages(), tables, root));
