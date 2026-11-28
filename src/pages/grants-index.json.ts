import type { APIRoute } from 'astro';
import { isListed, loadAllGrants, toIndexItem } from '../lib/grants';

/** 클라이언트 필터링용 경량 인덱스 (카드 렌더·필터에 필요한 최소 필드만). */
export const GET: APIRoute = async () => {
  const items = (await loadAllGrants()).filter(isListed).map(toIndexItem);
  return new Response(JSON.stringify(items), { headers: { 'content-type': 'application/json; charset=utf-8' } });
};
