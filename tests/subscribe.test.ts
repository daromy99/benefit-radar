import { describe, expect, it } from 'vitest';
import { LIMITS, handleSubscribeApi, type SubscribeDeps } from '../src/lib/subscribe/http';
import { normalizeEmail } from '../src/lib/subscribe/validate';
import type { Subscriber } from '../src/lib/subscribe/types';
import { SITE, legacyDb, mailbox, memDb, req } from './sub-helpers';

function setup(over: Partial<SubscribeDeps> = {}, db: ReturnType<typeof memDb> = memDb()) {
  const mb = mailbox();
  let t = Date.UTC(2026, 11, 5, 0, 0, 0);
  const deps: SubscribeDeps = { db, sendMail: mb.send, siteUrl: SITE, now: () => t, ...over };
  const call = (r: Request) => handleSubscribeApi(r, deps);
  const rows = () => db.raw.prepare('SELECT * FROM subscribers').all() as unknown as Subscriber[];
  return { db, mb, call, rows, advance: (ms: number) => (t += ms) };
}
const sub = (email: string, extra: object = {}, ip?: string) =>
  req('/api/subscribe', { json: { email, region: '서울', target_group: 'youth', ...extra }, ip });

describe('email 정규화', () => {
  it('소문자·trim, 잘못된 형식 거부', () => {
    expect(normalizeEmail('  Foo@Example.COM ')).toBe('foo@example.com');
    for (const bad of ['a@b', 'no-at.com', 'a b@c.com', 'a@b..com', '', 'x\r\nBcc: y@z.com@a.com', 5]) expect(normalizeEmail(bad)).toBeNull();
  });
});

describe('POST /api/subscribe', () => {
  it('신청 → 미인증 행 저장 + 인증 메일(수신거부 링크·헤더 포함)', async () => {
    const s = setup();
    const res = await s.call(sub('Me@Example.com'));
    expect(res.status).toBe(200);
    const [row] = s.rows();
    expect(row).toMatchObject({ email: 'me@example.com', region: '서울', target_group: 'youth', verified: 0 });
    expect(row.verify_token).toMatch(/^[0-9a-f]{64}$/);
    expect(s.mb.sent).toHaveLength(1);
    const m = s.mb.sent[0];
    expect(m.html + m.text).toContain(`/api/verify?token=${row.verify_token}`);
    expect(m.html).toContain(`/api/unsubscribe?token=${row.unsubscribe_token}`);
    expect(m.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
  });

  it('잘못된 입력·Origin·Content-Type 거부', async () => {
    const s = setup();
    expect((await s.call(sub('nope'))).status).toBe(400);
    expect((await s.call(sub('a@example.com', { region: '화성' }))).status).toBe(400);
    expect((await s.call(req('/api/subscribe', { json: { email: 'a@example.com' }, origin: 'https://evil.example' }))).status).toBe(403);
    expect((await s.call(req('/api/subscribe', { json: { email: 'a@example.com' }, origin: null }))).status).toBe(403);
    expect((await s.call(req('/api/subscribe', { method: 'POST', body: 'email=a@example.com' }))).status).toBe(400);
    expect((await s.call(req('/api/subscribe', { method: 'GET' }))).status).toBe(405);
    expect(s.rows()).toHaveLength(0);
  });

  it('Origin: null + Sec-Fetch-Site: same-origin 은 출처 검사를 통과한다 (Referrer-Policy: no-referrer 문서)', async () => {
    const s = setup();
    // 본문이 JSON 이 아니면 400 — 403(출처 거부)이 아니면 출처 검사는 통과한 것
    const res = await s.call(
      req('/api/subscribe', {
        method: 'POST',
        origin: null,
        headers: { origin: 'null', 'sec-fetch-site': 'same-origin' },
        body: 'email=a@example.com',
      }),
    );
    expect(res.status).toBe(400);
    const blocked = await s.call(
      req('/api/subscribe', {
        method: 'POST',
        origin: null,
        headers: { origin: 'null', 'sec-fetch-site': 'cross-site' },
        body: 'email=a@example.com',
      }),
    );
    expect(blocked.status).toBe(403);
  });

  it('허니팟이 채워지면 성공처럼 응답하되 저장·발송 없음', async () => {
    const s = setup();
    expect((await s.call(sub('bot@example.com', { website: 'http://spam' }))).status).toBe(200);
    expect(s.rows()).toHaveLength(0);
    expect(s.mb.sent).toHaveLength(0);
  });

  it('중복 신청: 쿨다운 내 재신청은 메일 1통만, 행 1개', async () => {
    const s = setup();
    await s.call(sub('dup@example.com'));
    await s.call(sub('DUP@example.com', { region: '경기' }));
    expect(s.rows()).toHaveLength(1);
    expect(s.mb.sent).toHaveLength(1);
    s.advance(LIMITS.resendCooldownMs + 1);
    await s.call(sub('dup@example.com', { region: '경기' }));
    expect(s.mb.sent).toHaveLength(2);
    expect(s.rows()[0].region).toBe('경기'); // 미인증 상태에서는 조건 갱신
  });

  it('이미 인증된 주소: 동일 응답, 메일·변경 없음', async () => {
    const s = setup();
    await s.call(sub('v@example.com'));
    s.db.raw.prepare('UPDATE subscribers SET verified = 1').run();
    s.advance(LIMITS.resendCooldownMs + 1);
    const res = await s.call(sub('v@example.com', { region: '부산' }));
    expect(res.status).toBe(200);
    expect(s.mb.sent).toHaveLength(1);
    expect(s.rows()[0].region).toBe('서울');
  });

  it('IP 레이트 리밋: 10분 5회 초과 시 429', async () => {
    const s = setup();
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await s.call(sub(`u${i}@example.com`, {}, '9.9.9.9'))).status);
    expect(codes.slice(0, 5).every((c) => c === 200)).toBe(true);
    expect(codes.slice(5)).toEqual([429, 429]);
    // 다른 IP 는 영향 없음
    expect((await s.call(sub('other@example.com', {}, '8.8.8.8'))).status).toBe(200);
    // 구간이 지나면 다시 허용
    s.advance(11 * 60 * 1000);
    expect((await s.call(sub('later@example.com', {}, '9.9.9.9'))).status).toBe(200);
  });

  it('인증 메일 전체 일일 상한', async () => {
    const s = setup();
    let last = 200;
    for (let i = 0; i < LIMITS.globalVerifyPerDay + 1; i++) last = (await s.call(sub(`g${i}@example.com`, {}, `10.0.${i % 250}.${Math.floor(i / 250)}`))).status;
    expect(last).toBe(503);
    expect(s.mb.sent).toHaveLength(LIMITS.globalVerifyPerDay);
  });

  it('발송 실패 시 새 행을 남기지 않고 502', async () => {
    const s = setup({ sendMail: async () => { throw new Error('brevo down'); } });
    expect((await s.call(sub('f@example.com'))).status).toBe(502);
    expect(s.rows()).toHaveLength(0);
  });

  it('Brevo 미설정이면 503', async () => {
    const s = setup({ sendMail: null });
    expect((await s.call(sub('n@example.com'))).status).toBe(503);
  });
});

describe('verify / unsubscribe', () => {
  async function pending() {
    const s = setup();
    await s.call(sub('p@example.com'));
    return { s, row: s.rows()[0] };
  }

  it('GET 은 확인 페이지만(스캐너 자동 클릭으로 확정 안 됨), POST 로 확정', async () => {
    const { s, row } = await pending();
    const get = await s.call(req(`/api/verify?token=${row.verify_token}`));
    expect(get.status).toBe(200);
    expect(await get.text()).toContain('<form method="post"');
    expect(s.rows()[0].verified).toBe(0);
    const post = await s.call(req('/api/verify', { method: 'POST', body: new URLSearchParams({ token: row.verify_token }) }));
    expect(post.status).toBe(200);
    expect(s.rows()[0]).toMatchObject({ verified: 1 });
    expect(s.rows()[0].verified_at).toBeTruthy();
  });

  it('잘못된/없는 토큰, 만료 토큰 거부', async () => {
    const { s, row } = await pending();
    expect((await s.call(req('/api/verify?token=zzz'))).status).toBe(400);
    const none = await s.call(req('/api/verify', { method: 'POST', body: new URLSearchParams({ token: 'a'.repeat(64) }) }));
    expect(none.status).toBe(404);
    s.advance(LIMITS.verifyTtlMs + 1000);
    const late = await s.call(req('/api/verify', { method: 'POST', body: new URLSearchParams({ token: row.verify_token }) }));
    expect(late.status).toBe(410);
    expect(s.rows()[0].verified).toBe(0);
  });

  it('원클릭 수신거부(GET·POST): 행 삭제, 멱등', async () => {
    const { s, row } = await pending();
    const url = `/api/unsubscribe?token=${row.unsubscribe_token}`;
    expect((await s.call(req(url, { method: 'POST', body: 'List-Unsubscribe=One-Click' }))).status).toBe(200);
    expect(s.rows()).toHaveLength(0);
    const again = await s.call(req(url));
    expect(again.status).toBe(200);
    expect((await s.call(req('/api/unsubscribe?token=bad'))).status).toBe(400);
  });
});

describe('다중 대상 · 다중 혜택 유형', () => {
  it('배열·쉼표 문자열을 AUDIENCES 순서로 정규화해 저장하고, 인증 메일에 한국어 라벨을 보여 준다', async () => {
    const s = setup();
    const res = await s.call(sub('multi@example.com', { target_group: ['parent', 'worker'], benefit_types: ['housing', 'cash'] }));
    expect(res.status).toBe(200);
    expect(s.rows()[0]).toMatchObject({ target_group: 'worker,parent', benefit_types: 'cash,housing' });
    const m = s.mb.sent[0];
    expect(m.text).toContain('대상: 직장인 · 육아·학부모');
    expect(m.text).toContain('혜택: 현금·환급 · 주거');
  });

  it('쉼표 문자열도 같은 결과, 다중 선택 시 조건 표시가 함께 바뀐다', async () => {
    const s = setup();
    await s.call(sub('comma@example.com', { target_group: 'senior,founder', benefit_types: 'loan' }));
    expect(s.rows()[0]).toMatchObject({ target_group: 'founder,senior', benefit_types: 'loan' });
    expect(s.mb.sent[0].html).toContain('예비창업자 · 시니어');
  });

  it('아무것도 고르지 않으면(빈 배열) 전체로 저장', async () => {
    const s = setup();
    await s.call(sub('empty@example.com', { target_group: [], benefit_types: [] }));
    expect(s.rows()[0]).toMatchObject({ target_group: '전체', benefit_types: '전체' });
  });

  it('대상 6개·혜택 5개를 모두 고르면 전체로 정규화', async () => {
    const s = setup();
    await s.call(
      sub('all@example.com', {
        target_group: ['worker', 'business', 'founder', 'parent', 'youth', 'senior'],
        benefit_types: ['cash', 'voucher', 'loan', 'housing', 'startup'],
      }),
    );
    expect(s.rows()[0]).toMatchObject({ target_group: '전체', benefit_types: '전체' });
  });

  it('허용되지 않은 대상·혜택 유형은 400 으로 거부', async () => {
    const s = setup();
    expect((await s.call(sub('bad1@example.com', { target_group: ['worker', 'nope'] }))).status).toBe(400);
    expect((await s.call(sub('bad2@example.com', { target_group: 'worker,nope' }))).status).toBe(400);
    expect((await s.call(sub('bad3@example.com', { benefit_types: ['cash', 'nope'] }))).status).toBe(400);
    expect((await s.call(sub('bad4@example.com', { target_group: { worker: true } }))).status).toBe(400);
    expect(s.rows()).toHaveLength(0);
    expect(s.mb.sent).toHaveLength(0);
  });

  it('미인증 재신청이면 저장된 대상·혜택 유형을 새 조건으로 갱신', async () => {
    const s = setup();
    await s.call(sub('upd@example.com', { target_group: 'worker', benefit_types: 'cash' }));
    s.advance(LIMITS.resendCooldownMs + 1);
    await s.call(sub('upd@example.com', { target_group: ['youth', 'parent'], benefit_types: ['housing'] }));
    expect(s.rows()[0]).toMatchObject({ target_group: 'parent,youth', benefit_types: 'housing' });
    expect(s.mb.sent).toHaveLength(2);
  });

  it('benefit_types 컬럼이 없는 DB(마이그레이션 전)에서도 신청은 처리되고 대상은 저장된다', async () => {
    const s = setup({}, legacyDb());
    const res = await s.call(sub('legacy@example.com', { target_group: ['worker', 'parent'], benefit_types: 'cash' }));
    expect(res.status).toBe(200);
    const row = s.rows()[0];
    expect(row.target_group).toBe('worker,parent');
    expect(row.benefit_types).toBeUndefined(); // 컬럼 자체가 없다
    expect(s.mb.sent).toHaveLength(1);
    expect(s.mb.sent[0].text).not.toContain('혜택:'); // 저장되지 않았으므로 조건 표시에서 생략
  });
});
