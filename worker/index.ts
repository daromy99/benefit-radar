// Cloudflare Worker 엔트리. 정적 사이트는 Static Assets 가 직접 서빙하고,
// wrangler.jsonc 의 run_worker_first 로 지정한 옛 경로만 이 스크립트를 거친다.
//
// 「새는돈 캘린더」는 서버 기능을 쓰지 않는다. 여기 남은 것은 이전 서비스(혜택레이더)의 뒷정리뿐이다.
//   - /api/unsubscribe : 이미 보낸 알림 메일의 수신거부 링크. 구독자 행을 D1 에서 삭제한다.
//   - 그 밖의 옛 경로  : 410 Gone
import { withHostNoindex } from '../src/lib/seo/host';

interface D1Like {
  prepare(sql: string): { bind(...params: unknown[]): { run(): Promise<unknown> } };
}

interface Env {
  DB?: D1Like;
  SITE_URL?: string;
}

const UNSUBSCRIBE_PATH = '/api/unsubscribe';

function page(status: number, title: string, body: string): Response {
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;max-width:480px;margin:12vh auto;padding:0 20px;color:#14212b;line-height:1.6;word-break:keep-all}h1{font-size:22px}</style></head>
<body><h1>${title}</h1><p>${body}</p></body></html>`;
  return new Response(html, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
  });
}

/** GET(메일 링크)·POST(메일 앱의 원클릭 수신거부) 모두 한 번에 처리한다. 토큰 존재 여부는 알려 주지 않는다. */
async function unsubscribe(request: Request, url: URL, db: D1Like | undefined): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return page(405, '지원하지 않는 요청', '잘못된 접근입니다.');
  const token = url.searchParams.get('token') ?? '';
  if (!/^[0-9a-f]{64}$/.test(token)) return page(400, '유효하지 않은 링크', '메일의 수신거부 링크를 다시 눌러 주세요.');
  try {
    if (!db) throw new Error('DB binding missing');
    await db.prepare('DELETE FROM subscribers WHERE unsubscribe_token = ?').bind(token).run();
  } catch {
    return page(503, '잠시 후 다시 시도해 주세요', '지금은 수신거부를 처리하지 못했습니다. 잠시 후 메일의 링크를 다시 눌러 주세요.');
  }
  return page(200, '수신거부가 완료되었습니다', '이메일 주소를 삭제했습니다.');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const response =
      url.pathname === UNSUBSCRIBE_PATH
        ? await unsubscribe(request, url, env.DB)
        : page(410, '종료된 기능입니다', '혜택레이더의 마감 알림과 관련 기능은 종료되었습니다.');
    return withHostNoindex(response, url.hostname, env.SITE_URL);
  },
};
