import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { GrantSchema, RefundSchema } from './lib/schema';

const grants = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/grants' }),
  schema: GrantSchema,
});

const refunds = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/refunds' }),
  schema: RefundSchema,
});

export const collections = { grants, refunds };
