import { describe, expect, it } from 'vitest';
import { addDays } from '../src/lib/date';
import { handleMcp } from '../src/lib/mcp/http';
import { handleRpc } from '../src/lib/mcp/protocol';
import { buildFixture, makeGrant, TODAY } from './mcp-helpers';

const grants = [
  makeGrant({ id: 'a', title: '청년 월세 지원', audiences: ['youth'], benefitTypes: ['cash'], regions: ['서울'], benefit: { headline: '월세 지원', amountText: '월 20만원', amountMax: null }, period: { kind: 'fixed', startDate: addDays(TODAY, -1), endDate: addDays(TODAY, 3), rawText: '기간 원문' } }),
  makeGrant({ id: 'b', title: '소상공인 융자', audiences: ['business'], benefitTypes: ['loan'] }),
];
const fx = buildFixture(grants);
const ctx = { store: fx.store, today: TODAY };

const rpc = (method: string, params?: unknown, id: number | string | null = 1) => ({ jsonrpc: '2.0', id, method, params });
const call = (name: string, args?: unknown) => handleRpc(rpc('tools/call', { name, arguments: args }), ctx);

function post(body: unknown, headers: Record<string, string> = {}, now?: () => Date) {
  const req = new Request('https://x.test/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return handleMcp(req, { store: fx.store, now });
}

describe('protocol', () => {
  it('initialize: 지원 버전은 그대로, 미지원은 최신으로', async () => {
    for (const v of ['2025-03-26', '2025-06-18', '2025-11-25']) {
      const r = await handleRpc(rpc('initialize', { protocolVersion: v }), ctx);
      expect((r!.result as { protocolVersion: string }).protocolVersion).toBe(v);
    }
    const r = await handleRpc(rpc('initialize', { protocolVersion: '1999-01-01' }), ctx);
    const res = r!.result as { protocolVersion: string; serverInfo: { name: string }; capabilities: unknown; instructions: string };
    expect(res.protocolVersion).toBe('2025-11-25');
    expect(res.serverInfo.name).toBe('benefit-radar');
    expect(res.capabilities).toEqual({ tools: { listChanged: false } });
    expect(res.instructions).toContain('개인정보');
  });

  it('tools/list: 도구 4개, 모두 readOnly', async () => {
    const r = await handleRpc(rpc('tools/list'), ctx);
    const tools = (r!.result as { tools: Array<{ name: string; annotations: { readOnlyHint: boolean }; inputSchema: { additionalProperties: boolean }; outputSchema: object }> }).tools;
    expect(tools.map((t) => t.name)).toEqual(['search_benefits', 'get_grant_detail', 'get_refund_detail', 'list_urgent_deadlines']);
    for (const t of tools) {
      expect(t.annotations.readOnlyHint).toBe(true);
      expect(t.inputSchema.additionalProperties).toBe(false);
      expect(t.outputSchema).toBeTruthy();
    }
    const detail = tools[1] as unknown as { inputSchema: { properties: Record<string, unknown>; anyOf: unknown[] } };
    expect(Object.keys(detail.inputSchema.properties).sort()).toEqual(['id', 'title']);
    expect(detail.inputSchema.anyOf).toEqual([{ required: ['id'] }, { required: ['title'] }]);
    const refund = tools[2] as unknown as { inputSchema: { properties: { slug: { enum: string[] } } } };
    expect(refund.inputSchema.properties.slug.enum).toEqual(['a-refund', 'b-refund']);
  });

  it('search_benefits 정상 호출', async () => {
    const r = await call('search_benefits', { keyword: '월세', category: '청년', region: '서울', limit: 5 });
    const res = r!.result as { isError?: boolean; structuredContent: Record<string, any>; content: Array<{ text: string }> };
    expect(res.isError).toBeUndefined();
    const s = res.structuredContent;
    expect(JSON.parse(res.content[0].text)).toEqual(s);
    expect(res.content.at(-1)!.text).toBe('마감 임박(D-3) 알림 및 조건별 맞춤 알림은 mybenefitradar.com에서 무료 신청 가능');
    expect(s.items).toHaveLength(1);
    const it = s.items[0];
    expect(it.id).toBe('a');
    expect(it.region).toBe('서울');
    expect(it.audiences).toEqual(['청년']);
    expect(it.benefitTypes).toEqual(['현금·환급']);
    expect(it.amount).toBe('월 20만원');
    expect(it.url).toBe('https://example.test/grants/a');
    expect(it.status).toContain('D-3');
    expect(it.dDay).toBe('D-3');
    expect(s.basedOn).toBe(TODAY);
    expect(s.notice).toContain('공식 사이트가 아닙니다');
    expect(s.attribution.gov24).toBeTruthy();
    expect(s.sampleData).toBeUndefined();
  });

  it('샘플 데이터면 경고가 붙는다', async () => {
    const sf = buildFixture(grants, { isSample: true });
    const r = await handleRpc(rpc('tools/call', { name: 'list_urgent_deadlines', arguments: {} }), { store: sf.store, today: TODAY });
    const s = (r!.result as { structuredContent: Record<string, unknown> }).structuredContent;
    expect(s.sampleData).toBe(true);
    expect(s.warning).toBeTruthy();
  });

  it('get_refund_detail / list_urgent_deadlines', async () => {
    const r = await call('get_refund_detail', { slug: 'a-refund' });
    const s = (r!.result as { structuredContent: Record<string, any> }).structuredContent;
    expect(s.title).toBe('A 환급');
    expect(s.url).toBe('https://example.test/refunds/a-refund');
    expect(s.scamWarning).toContain('사칭');
    const bad = await call('get_refund_detail', { slug: 'draft-refund' });
    const b = bad!.result as { isError: boolean; content: Array<{ text: string }> };
    expect(b.isError).toBe(true);
    expect(b.content[0].text).toContain('a-refund');
    const u = await call('list_urgent_deadlines', { days: 7 });
    expect(((u!.result as { structuredContent: { items: Array<{ id: string }> } }).structuredContent).items.map((i) => i.id)).toEqual(['a']);
  });

  it('잘못된 인자는 isError 결과', async () => {
    const cases: Array<[string, unknown]> = [
      ['search_benefits', { limit: 0 }],
      ['search_benefits', { limit: 21 }],
      ['search_benefits', { limit: 1.5 }],
      ['search_benefits', { region: '화성' }],
      ['search_benefits', { category: '없는분류' }],
      ['search_benefits', { deadline_before: '2026-02-30' }],
      ['search_benefits', { keyword: 'x'.repeat(101) }],
      ['search_benefits', { keyword: 3 }],
      ['search_benefits', { bogus: 1 }],
      ['list_urgent_deadlines', { days: 31 }],
      ['get_refund_detail', {}],
    ];
    for (const [name, args] of cases) {
      const r = await call(name, args);
      expect(r!.error).toBeUndefined();
      expect((r!.result as { isError?: boolean }).isError, JSON.stringify([name, args])).toBe(true);
    }
  });

  it('개인정보처럼 보이는 키워드는 거부', async () => {
    for (const k of ['900101-1234567', '9001011234567', '010-1234-5678', '01012345678', 'me@example.com']) {
      const r = await call('search_benefits', { keyword: k });
      const res = r!.result as { isError?: boolean; content: Array<{ text: string }> };
      expect(res.isError, k).toBe(true);
      expect(res.content[0].text).toContain('개인정보');
    }
    const ok = await call('search_benefits', { keyword: '청년 월세 2026' });
    expect((ok!.result as { isError?: boolean }).isError).toBeUndefined();
  });

  it('알 수 없는 도구 -32602, 알 수 없는 메서드 -32601, ping, 알림', async () => {
    expect((await call('nope'))!.error?.code).toBe(-32602);
    expect((await handleRpc(rpc('resources/list'), ctx))!.error?.code).toBe(-32601);
    expect((await handleRpc(rpc('ping'), ctx))!.result).toEqual({});
    expect(await handleRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx)).toBeNull();
  });

  it('내부 오류는 일반 메시지만 노출', async () => {
    const broken = { store: { ...fx.store, meta: async () => { throw new Error('secret stack'); } }, today: TODAY };
    const r = await handleRpc(rpc('tools/call', { name: 'search_benefits', arguments: {} }), broken as never);
    expect(r!.error).toEqual({ code: -32603, message: 'Internal error' });
  });
});

describe('http', () => {
  it('GET 405', async () => {
    const r = await handleMcp(new Request('https://x.test/mcp'), { store: fx.store });
    expect(r.status).toBe(405);
    expect(r.headers.get('allow')).toBe('POST, OPTIONS');
  });

  it('OPTIONS 204 + CORS', async () => {
    const r = await handleMcp(new Request('https://x.test/mcp', { method: 'OPTIONS' }), { store: fx.store });
    expect(r.status).toBe(204);
    expect(r.headers.get('access-control-allow-origin')).toBe('*');
    expect(r.headers.get('access-control-allow-methods')).toBe('POST, OPTIONS');
    expect(r.headers.get('access-control-allow-headers')).toContain('mcp-protocol-version');
    expect(r.headers.get('access-control-max-age')).toBe('86400');
  });

  it('정상 요청 200, 헤더', async () => {
    const r = await post(rpc('ping'));
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('application/json');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('access-control-allow-origin')).toBe('*');
    expect(r.headers.get('mcp-session-id')).toBeNull();
    expect(await r.json()).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
  });

  it('413 / 415 / 400', async () => {
    const big = JSON.stringify(rpc('ping', { pad: 'x'.repeat(17000) }));
    expect((await post(big)).status).toBe(413);
    const declared = new Request('https://x.test/mcp', { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': '99999' }, body: '{}' });
    expect((await handleMcp(declared, { store: fx.store })).status).toBe(413);
    const text = new Request('https://x.test/mcp', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
    expect((await handleMcp(text, { store: fx.store })).status).toBe(415);
    const bad = await post('{not json');
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { code: number }; id: null }).error.code).toBe(-32700);
    const batch = await post([rpc('ping')]);
    expect(batch.status).toBe(400);
    expect(((await batch.json()) as { error: { code: number } }).error.code).toBe(-32600);
    expect((await post(rpc('ping'), { 'mcp-protocol-version': '1999-01-01' })).status).toBe(400);
    expect((await post(rpc('ping'), { 'mcp-protocol-version': '2025-06-18' })).status).toBe(200);
  });

  it('알림·응답 메시지는 202 빈 본문', async () => {
    const n = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(n.status).toBe(202);
    expect(await n.text()).toBe('');
    expect((await post({ jsonrpc: '2.0', id: 5, result: {} })).status).toBe(202);
  });

  it('now 주입으로 KST 날짜 경계를 따른다', async () => {
    const todayOf = async (iso: string) => {
      const r = await post(rpc('tools/call', { name: 'list_urgent_deadlines', arguments: {} }), {}, () => new Date(iso));
      return ((await r.json()) as { result: { structuredContent: { today: string } } }).result.structuredContent.today;
    };
    expect(await todayOf('2026-11-29T14:59:59Z')).toBe('2026-11-29');
    expect(await todayOf('2026-11-29T15:00:00Z')).toBe('2026-11-30');
  });
});
