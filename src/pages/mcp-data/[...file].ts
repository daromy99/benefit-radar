import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import { loadAllGrants } from '../../lib/grants';
import { todayKST } from '../../lib/date';
import { SITE_URL } from '../../lib/site';
import { buildMcpIndex } from '../../lib/mcp/build-index';

// 빌드당 한 번만 생성 (getStaticPaths 와 GET 이 공유).
let cached: Promise<Map<string, string>> | null = null;
function getIndex(): Promise<Map<string, string>> {
  cached ??= (async () => {
    const grants = await loadAllGrants();
    const refunds = (await getCollection('refunds')).map((e) => ({ slug: e.id, data: e.data, body: e.body ?? '' }));
    return buildMcpIndex({
      grants,
      refunds,
      today: todayKST(),
      isSample: grants.some((g) => g.isSample),
      siteUrl: SITE_URL,
    });
  })();
  return cached;
}

export const getStaticPaths: GetStaticPaths = async () => {
  const map = await getIndex();
  return [...map.keys()].map((file) => ({ params: { file } }));
};

export const GET: APIRoute = async ({ params }) => {
  const map = await getIndex();
  const content = map.get(params.file ?? '');
  if (content === undefined) return new Response('Not found', { status: 404 });
  const type = params.file!.endsWith('.json') ? 'application/json' : 'text/plain';
  return new Response(content, { headers: { 'content-type': `${type}; charset=utf-8` } });
};
