// JSON-RPC 2.0 디스패처 (MCP 서버 측). 상태 없음.
import { callTool, listTools } from './tools';
import type { ToolContext } from './tools';
import { RpcError } from './types';

export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;

export const SERVER_INSTRUCTIONS =
  '혜택레이더는 정부·지자체의 공개된 지원금·혜택 공고를 검색하는 비공식 사이트입니다(정부·공공기관 공식 사이트가 아님). ' +
  '금액·기간·신청 URL은 공공 API 원문 기준이며 계산하거나 추정한 값이 아닙니다. 신청 전에는 반드시 각 공고의 공식 링크에서 내용을 다시 확인하세요. ' +
  '환급금을 사칭하는 문자·전화(수수료 요구, 링크 클릭·앱 설치 유도)에 주의하세요. ' +
  '주민등록번호·전화번호·이메일 등 개인정보는 입력하지 마세요. 이 서버는 읽기 전용이며 개인정보를 저장하지 않습니다.';

type Id = string | number | null;

export interface RpcResponse {
  jsonrpc: '2.0';
  id: Id;
  result?: unknown;
  error?: { code: number; message: string };
}

function ok(id: Id, result: unknown): RpcResponse {
  return { jsonrpc: '2.0', id, result };
}

export function rpcError(id: Id, code: number, message: string): RpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** 요청이면 응답 객체, 알림/응답 메시지면 null. */
export async function handleRpc(msg: unknown, ctx: ToolContext): Promise<RpcResponse | null> {
  if (!isObject(msg)) return rpcError(null, -32600, 'Invalid Request');
  const hasId = 'id' in msg;
  if (typeof msg.method !== 'string') {
    // 클라이언트가 보낸 응답(result/error)은 무시, 그 외는 잘못된 요청.
    if ('result' in msg || 'error' in msg) return null;
    return rpcError(null, -32600, 'Invalid Request');
  }
  if (!hasId) return null; // 알림
  const rawId = msg.id;
  if (!(typeof rawId === 'string' || typeof rawId === 'number' || rawId === null)) {
    return rpcError(null, -32600, 'Invalid Request');
  }
  const id: Id = rawId;
  const params = isObject(msg.params) ? msg.params : {};

  try {
    switch (msg.method) {
      case 'initialize': {
        const asked = params.protocolVersion;
        const version =
          typeof asked === 'string' && (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(asked)
            ? asked
            : SUPPORTED_PROTOCOL_VERSIONS[0];
        return ok(id, {
          protocolVersion: version,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'benefit-radar', title: '혜택레이더', version: '1.0.0' },
          instructions: SERVER_INSTRUCTIONS,
        });
      }
      case 'ping':
        return ok(id, {});
      case 'tools/list': {
        let meta;
        try {
          meta = await ctx.store.meta();
        } catch {
          meta = undefined; // slug enum 없이도 목록은 제공
        }
        return ok(id, { tools: listTools(meta) });
      }
      case 'tools/call': {
        if (typeof params.name !== 'string') return rpcError(id, -32602, 'Invalid params: name 이 필요합니다.');
        return ok(id, await callTool(params.name, params.arguments, ctx));
      }
      default:
        return rpcError(id, -32601, `Method not found: ${msg.method}`);
    }
  } catch (e) {
    if (e instanceof RpcError) return rpcError(id, e.code, e.message);
    return rpcError(id, -32603, 'Internal error');
  }
}
