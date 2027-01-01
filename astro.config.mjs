import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { assertNoSampleInProduction } from './scripts/lib/guards.ts';
import { indexableGrantIds } from './src/lib/dedupe.ts';
import { todayKST } from './src/lib/date.ts';

const site = process.env.PUBLIC_SITE_URL || 'https://benefit-radar.example.com';
const isProduction = process.env.SITE_ENV === 'production';
const grantsDir = join(process.cwd(), 'src/content/grants');
const refundsDir = join(process.cwd(), 'src/content/refunds');

/** 빌드 시점의 공고 JSON을 가볍게 읽는다 (zod 검증은 content collection이 수행). */
function readGrants() {
  if (!existsSync(grantsDir)) return [];
  return readdirSync(grantsDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(grantsDir, f), 'utf8')));
}

const grants = readGrants();
const hasSample = grants.some((g) => g.isSample);

// 인덱싱 가능한 URL만 사이트맵에 넣는다 (noindex 페이지 제외).
// 같은 groupKey(같은 사업)는 대표 1장만 남기고 지역 변형은 뺀다 — 공고 상세 noindex 와 같은 기준.
const indexableIds = indexableGrantIds(grants, todayKST());
const excluded = new Set(['/saved', '/404']);
for (const g of grants) if (!indexableIds.has(g.id)) excluded.add(`/grants/${g.id}`);
if (existsSync(refundsDir)) {
  for (const f of readdirSync(refundsDir).filter((x) => x.endsWith('.md'))) {
    const body = readFileSync(join(refundsDir, f), 'utf8');
    if (!/reviewStatus:\s*["']?verified/.test(body)) excluded.add(`/refunds/${f.replace(/\.md$/, '')}`);
  }
}

/** SITE_ENV=production 에서 샘플 데이터가 있으면 빌드를 중단하는 가드 (엣지케이스 #9). */
const sampleGuard = {
  name: 'sample-production-guard',
  hooks: {
    'astro:config:setup': () => {
      assertNoSampleInProduction(grants, process.env.SITE_ENV);
    },
  },
};

export default defineConfig({
  site,
  output: 'static',
  trailingSlash: 'never',
  build: { format: 'file' },
  integrations: [
    sampleGuard,
    sitemap({
      filter: (page) => {
        if (!isProduction || hasSample) return false;
        const path = new URL(page).pathname.replace(/\/$/, '').replace(/\.html$/, '');
        return !excluded.has(path);
      },
    }),
  ],
  vite: { plugins: [tailwindcss()] },
});
