import type { APIRoute, GetStaticPaths } from 'astro';

import { copyResponse, docsPages } from '../../lib/docs-markdown';

export const getStaticPaths = (async () =>
  (await docsPages()).map((page) => ({ params: { slug: page.id }, props: { page } }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) => copyResponse(props.page);
