// Streamable HTTP 전송 (stateless, JSON 응답만). 요청 본문·인자는 어디에도 기록하지 않는다.
// (계측에는 익명 분류 라벨 client:<라벨> 과 정규화된 검색어 q:<검색어> 만 예외로 넘긴다.)
import { todayKST } from '../date';
import { metricEventsFor, metricExtraEventsFor } from './metrics';
import { handleRpc, rpcError, SUPPORTED_PROTOCOL_VERSIONS } from './protocol';
import type { Store } from './store';

export const MAX_BODY_BYTES = 16384;

export interface McpDeps {
  store: Store;
  now?: () => Date;
  /**
   * 호출 계측 콜백(선택). 메서드·도구명 이벤트와 익명 분류 이벤트(client:<라벨>, q:<정규화 검색어>)만 넘긴다.
   * 원문 User-Agent·검색어 원문·공고 id·title 등 요청 인자는 넘기지 않는다.
   * 콜백에서 예외가 나도 응답에는 영향이 없다.
   */
  onEvents?: (events: string[], date: string, nowMs: number) => void;
}

const BASE_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'cache-control': 'no-store',
};

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...BASE_HEADERS, 'content-type': 'application/json; charset=utf-8', ...extra },
  });
}

function plain(status: number, extra: Record<string, string> = {}): Response {
  return new Response(null, { status, headers: { ...BASE_HEADERS, ...extra } });
}

export async function handleMcp(request: Request, deps: McpDeps): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return plain(204, {
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type, accept, mcp-protocol-version, mcp-session-id',
      'access-control-max-age': '86400',
    });
  }
  if (request.method !== 'POST') return plain(405, { allow: 'POST, OPTIONS' });

  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return json(413, rpcError(null, -32600, 'Payload too large'));

  const ctype = (request.headers.get('content-type') ?? '').toLowerCase();
  if (!/^application\/(json|[\w.+-]+\+json)\b/.test(ctype)) {
    return json(415, rpcError(null, -32600, 'Content-Type must be application/json'));
  }

  const version = request.headers.get('mcp-protocol-version');
  if (version !== null && !(SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(version)) {
    return json(400, rpcError(null, -32600, `Unsupported MCP-Protocol-Version. Supported: ${SUPPORTED_PROTOCOL_VERSIONS.join(', ')}`));
  }

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES || new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return json(413, rpcError(null, -32600, 'Payload too large'));
  }

  let msg: unknown;
  try {
    msg = JSON.parse(text);
  } catch {
    return json(400, rpcError(null, -32700, 'Parse error'));
  }
  if (Array.isArray(msg)) return json(400, rpcError(null, -32600, 'Batch requests are not supported'));
  if (typeof msg !== 'object' || msg === null) return json(400, rpcError(null, -32600, 'Invalid Request'));

  const now = deps.now?.() ?? new Date();
  const today = todayKST(now);
  const events = metricEventsFor(msg);
  if (events.length && deps.onEvents) {
    // 익명 분류 이벤트: initialize → client:<라벨>, tools/call(search_benefits) → q:<정규화 검색어>
    const extra = metricExtraEventsFor(msg, request.headers.get('user-agent'));
    try {
      deps.onEvents(extra.length ? [...events, ...extra] : events, today, now.getTime());
    } catch {
      // 계측 실패는 본 응답에 영향을 주지 않는다.
    }
  }
  const res = await handleRpc(msg, { store: deps.store, today });
  if (res === null) return plain(202);
  if (res.error?.code === -32600) return json(400, res);
  return json(200, res);
}
