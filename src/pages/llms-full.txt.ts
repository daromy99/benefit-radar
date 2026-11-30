import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { loadAllGrants } from '../lib/grants';
import { buildLlmsFullTxt } from '../lib/llms';
import { IS_PRODUCTION, SITE_URL } from '../lib/site';
import { todayKST } from '../lib/date';

export const GET: APIRoute = async () => {
  const grants = await loadAllGrants();
  const refunds = (await getCollection('refunds')).map((e) => ({ slug: e.id, data: e.data, body: e.body ?? '' }));
  const preview = grants.some((g) => g.isSample) || !IS_PRODUCTION;
  const body = buildLlmsFullTxt({ siteUrl: SITE_URL, today: todayKST(), preview, refunds, grants });
  return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
};
