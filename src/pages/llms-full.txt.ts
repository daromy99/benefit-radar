import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { loadAllGrants } from '../lib/grants';
import { buildLlmsFullTxt } from '../lib/llms';
import { sortGuides } from '../lib/guides';
import { REGION_HUBS, TARGET_HUBS, hubPath } from '../lib/hubs';
import { IS_PRODUCTION, SITE_URL } from '../lib/site';
import { todayKST } from '../lib/date';

export const GET: APIRoute = async () => {
  const grants = await loadAllGrants();
  const refunds = (await getCollection('refunds')).map((e) => ({ slug: e.id, data: e.data, body: e.body ?? '' }));
  const guides = sortGuides(await getCollection('guides')).map((e) => ({
    slug: e.id,
    data: { title: e.data.title, description: e.data.description, category: e.data.category },
  }));
  const hubs = [
    { label: `지역별 지원금 (시·도 ${REGION_HUBS.length}곳)`, path: '/regions' },
    ...REGION_HUBS.map((h) => ({ label: `${h.label} 지원금`, path: hubPath(h) })),
    { label: `대상별 지원금 (${TARGET_HUBS.length}개 대상)`, path: '/targets' },
    ...TARGET_HUBS.map((t) => ({ label: t.headline, path: hubPath(t) })),
  ];
  const preview = grants.some((g) => g.isSample) || !IS_PRODUCTION;
  const body = buildLlmsFullTxt({ siteUrl: SITE_URL, today: todayKST(), preview, refunds, grants, guides, hubs });
  return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
};
