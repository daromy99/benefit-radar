import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { todayKST } from '../lib/date';
import { loadAllGrants } from '../lib/grants';
import { buildRssXml } from '../lib/rss';
import { SITE_URL } from '../lib/site';

/** 표준 RSS 2.0 피드 (/rss.xml). 빌드 때 정적 파일로 생성된다. */
export const GET: APIRoute = async () => {
  const [grants, guides, refunds] = await Promise.all([loadAllGrants(), getCollection('guides'), getCollection('refunds')]);
  const xml = buildRssXml({
    siteUrl: SITE_URL,
    today: todayKST(),
    grants,
    guides: guides.map((e) => ({ slug: e.id, data: e.data })),
    refunds: refunds.map((e) => ({ slug: e.id, data: e.data })),
  });
  return new Response(xml, {
    headers: {
      'content-type': 'application/rss+xml; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
};
