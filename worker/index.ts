// Cloudflare Worker 엔트리. 정적 사이트는 그대로 Static Assets 가 서빙하고,
// wrangler.jsonc 의 run_worker_first 로 지정한 /mcp 만 이 스크립트를 거친다.
// (정적 요청은 Worker 를 호출하지 않으므로 무료 티어 요청 한도를 쓰지 않는다)
import { handleMcp } from '../src/lib/mcp/http';
import { createStore } from '../src/lib/mcp/store';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/mcp') {
      // 인덱스는 같은 배포의 정적 에셋(/mcp-data/*)에서 읽는다. 서브리퀘스트 없이 에셋 바인딩으로 조회.
      const store = createStore((path) => env.ASSETS.fetch(new Request(new URL(path, url))));
      return handleMcp(request, { store });
    }
    // 그 외 경로가 들어오면 기존 정적 서빙(404 페이지 포함)으로 넘긴다.
    return env.ASSETS.fetch(request);
  },
};
