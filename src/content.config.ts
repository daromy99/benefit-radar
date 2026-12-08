import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { GrantSchema, GuideSchema, RefundSchema } from './lib/schema';

const grants = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/grants' }),
  schema: GrantSchema,
});

const refunds = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/refunds' }),
  schema: RefundSchema,
});

const guides = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/guides' }),
  schema: GuideSchema,
});

export const collections = { grants, refunds, guides };
