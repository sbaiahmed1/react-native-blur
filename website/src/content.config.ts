import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

import { DOC_GROUPS } from './lib/docs-order';


const docs = defineCollection({
  loader: glob({ base: './src/content/docs', pattern: '**/*.mdx' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    group: z.enum(DOC_GROUPS),
    order: z.number(),
    platforms: z.array(z.enum(['ios', 'android', 'web'])).optional(),
  }),
});

export const collections = { docs };
