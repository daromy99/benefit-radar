import type { APIRoute } from 'astro';
import { SITE_URL } from '../lib/site';

/** PUBLIC_SITE_URL 기준으로 사이트맵 주소를 만든다 (도메인 바뀔 때 수동 수정 불필요). */
export const GET: APIRoute = () =>
  new Response(`User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap-index.xml\n`, {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
