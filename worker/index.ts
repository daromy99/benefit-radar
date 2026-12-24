// Cloudflare Worker 엔트리. 정적 사이트는 그대로 Static Assets 가 서빙하고,
// wrangler.jsonc 의 run_worker_first 로 지정한 경로(/mcp, /api/*)만 이 스크립트를 거친다.
// (정적 요청은 Worker 를 호출하지 않으므로 무료 티어 요청 한도를 쓰지 않는다)
import { ADMIN_PATH, handleAdmin } from '../src/lib/admin/http';
import { handleMcp } from '../src/lib/mcp/http';
import { recordMcpMetrics } from '../src/lib/mcp/metrics';
import { handleRegistryAuth, MCP_REGISTRY_AUTH_PATH } from '../src/lib/mcp/registry-auth';
import { createStore } from '../src/lib/mcp/store';
import { withHostNoindex } from '../src/lib/seo/host';
import { STATS_PATH, handleStatsApi } from '../src/lib/stats/http';
import { createBrevoSender } from '../src/lib/subscribe/brevo';
import { SUBSCRIBE_PATHS, handleSubscribeApi } from '../src/lib/subscribe/http';
import { DEFAULT_SITE_URL } from '../src/lib/subscribe/mail';
import { d1Db, type D1Like } from '../src/lib/subscribe/types';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** D1 (subscribers) */
  DB?: D1Like;
  /** 시크릿: `wrangler secret put BREVO_API_KEY` */
  BREVO_API_KEY?: string;
  BREVO_SENDER_EMAIL?: string;
  SITE_URL?: string;
  /** 선택 시크릿: IP 해시 솔트 */
  RATE_LIMIT_SALT?: string;
  /** 시크릿: 일별 통계 API 토큰 (`wrangler secret put STATS_TOKEN`). 없으면 /api/stats/daily 는 503 */
  STATS_TOKEN?: string;
  /** 시크릿: 관리자 페이지(/admin) 토큰 (`wrangler secret put ADMIN_TOKEN`). 없으면 STATS_TOKEN 폴백, 둘 다 없으면 503 */
  ADMIN_TOKEN?: string;
}

/** Worker 실행 컨텍스트 중 여기서 쓰는 부분만 (테스트에서 생략 가능). */
interface ExecutionContext {
  waitUntil?(promise: Promise<unknown>): void;
}

/** run_worker_first 로 들어온 요청을 담당 핸들러로 넘긴다. */
async function route(request: Request, env: Env, url: URL, ctx?: ExecutionContext): Promise<Response> {
  if (url.pathname === '/mcp') {
    // 인덱스는 같은 배포의 정적 에셋(/mcp-data/*)에서 읽는다. 서브리퀘스트 없이 에셋 바인딩으로 조회.
    const store = createStore((path) => env.ASSETS.fetch(new Request(new URL(path, url))));
    const db = env.DB ? d1Db(env.DB) : null;
    return handleMcp(request, {
      store,
      // 호출 계측: 메서드·도구명 횟수와 접속 AI 라벨·익명 검색어 횟수만 D1 rate_limits 에 일별로 올린다 (IP·원문 UA·공고 ID 미저장).
      // 기록 실패는 응답에 영향을 주지 않는다. 응답을 기다리게 하지 않도록 waitUntil 로 넘긴다.
      onEvents:
        db === null
          ? undefined
          : (events, date, nowMs) => {
              const p = recordMcpMetrics(db, date, events, nowMs).catch(() => {});
              if (ctx?.waitUntil) ctx.waitUntil(p);
            },
    });
  }
  if (url.pathname === MCP_REGISTRY_AUTH_PATH) {
    return handleRegistryAuth(request);
  }
  if (url.pathname === STATS_PATH) {
    // 읽기 전용 통계. STATS_TOKEN 이 없으면 핸들러가 503 으로 끈다.
    if (!env.DB) return new Response('Service unavailable', { status: 503, headers: { 'cache-control': 'no-store' } });
    return handleStatsApi(request, { db: d1Db(env.DB), token: env.STATS_TOKEN });
  }
  if (url.pathname === ADMIN_PATH || url.pathname === `${ADMIN_PATH}/`) {
    if (!env.DB) return new Response('Service unavailable', { status: 503, headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
    return handleAdmin(request, {
      db: d1Db(env.DB),
      adminToken: env.ADMIN_TOKEN,
      statsToken: env.STATS_TOKEN,
      siteUrl: env.SITE_URL,
    });
  }
  if ((SUBSCRIBE_PATHS as readonly string[]).includes(url.pathname)) {
    if (!env.DB) return new Response('Service unavailable', { status: 503, headers: { 'cache-control': 'no-store' } });
    const siteUrl = (env.SITE_URL ?? DEFAULT_SITE_URL).replace(/\/$/, '');
    const sendMail =
      env.BREVO_API_KEY && env.BREVO_SENDER_EMAIL
        ? createBrevoSender({ apiKey: env.BREVO_API_KEY, senderEmail: env.BREVO_SENDER_EMAIL })
        : null;
    return handleSubscribeApi(request, { db: d1Db(env.DB), sendMail, siteUrl, rateSalt: env.RATE_LIMIT_SALT });
  }
  // 그 외 경로가 들어오면 기존 정적 서빙(404 페이지 포함)으로 넘긴다.
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const response = await route(request, env, url, ctx);
    // 본도메인(mybenefitradar.com)이 아닌 호스트 — workers.dev·프리뷰 — 는 색인 금지.
    // 정적 페이지는 public/_headers 의 호스트 규칙이 담당하고, 여기서는 Worker 가 만든 응답을 덮는다.
    return withHostNoindex(response, url.hostname, env.SITE_URL);
  },
};
