import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SUBSCRIBE_PATHS, handleSubscribeApi, type SubscribeDeps } from '../src/lib/subscribe/http';
import { PREFERENCES_PATH } from '../src/lib/subscribe/preferences';
import type { Subscriber } from '../src/lib/subscribe/types';
import { SITE, legacyDb, mailbox, memDb, req } from './sub-helpers';

function setup(over: Partial<SubscribeDeps> = {}, db: ReturnType<typeof memDb> = memDb()) {
  const mb = mailbox();
  const deps: SubscribeDeps = { db, sendMail: mb.send, siteUrl: SITE, ...over };
  const call = (r: Request) => handleSubscribeApi(r, deps);
  const rows = () => db.raw.prepare('SELECT * FROM subscribers').all() as unknown as Subscriber[];
  return { db, mb, call, rows };
}

/** 신청 → 인증 메일 확인 → 인증 완료까지 마친 구독자 1명을 만든다. */
async function verified(cond: { region?: string; target_group?: unknown; benefit_types?: unknown } = {}, db = memDb()) {
  const s = setup({}, db);
  const res = await s.call(
    req('/api/subscribe', {
      json: { email: 'Person@Example.com', region: '서울', target_group: ['worker', 'parent'], benefit_types: ['cash', 'housing'], ...cond },
    }),
  );
  expect(res.status).toBe(200);
  const row = s.rows()[0];
  const ok = await s.call(req('/api/verify', { method: 'POST', body: new URLSearchParams({ token: row.verify_token }) }));
  expect(ok.status).toBe(200);
  return { ...s, row: s.rows()[0] };
}

const form = (fields: Record<string, string | string[]>, token?: string) => {
  const p = new URLSearchParams();
  if (token) p.set('token', token);
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) p.append(k, x);
  return p;
};

describe('GET /preferences (알림 조건 변경 화면)', () => {
  it('인증된 구독자의 현재 조건을 체크박스로 보여 주고, 이메일은 마스킹하며 noindex·no-store 를 붙인다', async () => {
    const { call, row } = await verified();
    const res = await call(req(`${PREFERENCES_PATH}?token=${row.unsubscribe_token}`));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toContain('noindex');
    const html = await res.text();
    expect(html).toContain('<meta name="robots" content="noindex');
    expect(html).toContain('p***@example.com');
    expect(html).not.toContain('person@example.com');
    expect(html).toContain('<option value="서울" selected>서울</option>');
    expect(html).toContain('name="target_group" value="worker" checked');
    expect(html).toContain('name="target_group" value="parent" checked');
    expect(html).toContain('name="target_group" value="전체">');
    expect(html).toContain('name="benefit_types" value="cash" checked');
    expect(html).toContain('name="benefit_types" value="housing" checked');
    expect(html).toContain('name="benefit_types" value="loan">');
    // 전체 지역이 아니므로 '전체 지역'은 선택되지 않는다
    expect(html).toContain('<option value="전체">전체 지역</option>');
  });

  it("'전체'로 저장된 조건은 '전체' 체크박스만 선택된다", async () => {
    const { call, row } = await verified({ region: '전체', target_group: [], benefit_types: [] });
    const html = await (await call(req(`${PREFERENCES_PATH}?token=${row.unsubscribe_token}`))).text();
    expect(html).toContain('<option value="전체" selected>전체 지역</option>');
    expect(html).toContain('name="target_group" value="전체" checked');
    expect(html).toContain('name="benefit_types" value="전체" checked');
    expect(html).not.toContain('name="target_group" value="worker" checked');
  });

  it('잘못된 토큰은 400, 없거나 미인증인 토큰은 같은 404 안내(존재 비노출)', async () => {
    const db = memDb();
    const s = setup({}, db);
    await s.call(req('/api/subscribe', { json: { email: 'pending@example.com', region: '서울', target_group: 'youth' } }));
    const unverified = s.rows()[0];
    const a = await s.call(req(`${PREFERENCES_PATH}?token=${unverified.unsubscribe_token}`));
    const b = await s.call(req(`${PREFERENCES_PATH}?token=${'f'.repeat(64)}`));
    expect(a.status).toBe(404);
    expect(b.status).toBe(404);
    expect(await a.text()).toBe(await b.text());
    expect((await s.call(req(`${PREFERENCES_PATH}?token=zzz`))).status).toBe(400);
    expect((await s.call(req(PREFERENCES_PATH))).status).toBe(400);
    // 미인증 토큰은 아무것도 바꾸지 못한다
    const post = await s.call(req(PREFERENCES_PATH, { method: 'POST', body: form({ region: '부산', target_group: 'youth' }, unverified.unsubscribe_token) }));
    expect(post.status).toBe(404);
    expect(s.rows()[0].region).toBe('서울');
  });

  it('GET/POST 외 메서드는 405', async () => {
    const res = await setup().call(req(PREFERENCES_PATH, { method: 'PUT' }));
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('GET, POST');
  });
});

describe('POST /preferences (알림 조건 저장)', () => {
  it('지역 1개 + 대상·혜택 유형 다중을 subscribe 와 같은 순서로 정규화해 저장한다', async () => {
    const { call, rows, row } = await verified();
    const res = await call(
      req(PREFERENCES_PATH, {
        body: form({ region: '경기', target_group: ['senior', 'founder'], benefit_types: ['loan'] }, row.unsubscribe_token),
      }),
    );
    expect(res.status).toBe(200);
    expect(rows()[0]).toMatchObject({ region: '경기', target_group: 'founder,senior', benefit_types: 'loan', verified: 1 });
    const html = await res.text();
    expect(html).toContain('알림 조건이 저장되었습니다');
    expect(html).toContain('<option value="경기" selected>경기</option>');
    expect(html).toContain('name="target_group" value="founder" checked');
    expect(html).toContain('name="benefit_types" value="loan" checked');
  });

  it('모두 고르거나 아무것도 고르지 않으면 전체, 전체+개별이면 개별만 남긴다', async () => {
    const { call, rows, row } = await verified();
    const all = await call(
      req(PREFERENCES_PATH, {
        body: form(
          {
            region: '전체',
            target_group: ['worker', 'business', 'founder', 'parent', 'youth', 'senior'],
            benefit_types: ['cash', 'voucher', 'loan', 'housing', 'startup'],
          },
          row.unsubscribe_token,
        ),
      }),
    );
    expect(all.status).toBe(200);
    expect(rows()[0]).toMatchObject({ region: '전체', target_group: '전체', benefit_types: '전체' });

    const none = await call(req(PREFERENCES_PATH, { body: form({ region: '부산' }, row.unsubscribe_token) }));
    expect(none.status).toBe(200);
    expect(rows()[0]).toMatchObject({ region: '부산', target_group: '전체', benefit_types: '전체' });

    const mixed = await call(
      req(PREFERENCES_PATH, { body: form({ region: '서울', target_group: ['전체', 'parent'], benefit_types: ['전체', 'voucher'] }, row.unsubscribe_token) }),
    );
    expect(mixed.status).toBe(200);
    expect(rows()[0]).toMatchObject({ region: '서울', target_group: 'parent', benefit_types: 'voucher' });
  });

  it('토큰을 쿼리에서 받아도 되고, 저장해도 토큰·이메일은 그대로다', async () => {
    const { call, rows, row } = await verified();
    const res = await call(
      req(`${PREFERENCES_PATH}?token=${row.unsubscribe_token}`, { body: form({ region: '대구', target_group: 'youth', benefit_types: 'cash' }) }),
    );
    expect(res.status).toBe(200);
    expect(rows()[0]).toMatchObject({
      email: 'person@example.com',
      verified: 1,
      unsubscribe_token: row.unsubscribe_token,
      verify_token: row.verify_token,
      region: '대구',
      target_group: 'youth',
      benefit_types: 'cash',
    });
  });

  it('허용되지 않은 값은 400 이고 저장하지 않는다', async () => {
    const { call, rows, row } = await verified();
    const before = { ...rows()[0] };
    const bad = [
      { region: '화성', target_group: 'worker', benefit_types: 'cash' },
      { region: '서울', target_group: ['worker', 'nope'], benefit_types: 'cash' },
      { region: '서울', target_group: 'worker', benefit_types: ['cash', 'nope'] },
    ];
    for (const f of bad) {
      const res = await call(req(PREFERENCES_PATH, { body: form(f, row.unsubscribe_token) }));
      expect(res.status).toBe(400);
    }
    expect(rows()[0]).toMatchObject({
      region: before.region,
      target_group: before.target_group,
      benefit_types: before.benefit_types,
    });
  });

  it('다른 출처(Origin 없음·불일치·null) POST 는 403 이고 저장하지 않는다', async () => {
    const { call, rows, row } = await verified();
    const before = { ...rows()[0] };
    const base = { region: '제주', target_group: 'worker', benefit_types: 'cash' };
    const cross = await call(req(PREFERENCES_PATH, { body: form(base, row.unsubscribe_token), origin: 'https://evil.example' }));
    expect(cross.status).toBe(403);
    const none = await call(req(PREFERENCES_PATH, { body: form(base, row.unsubscribe_token), origin: null }));
    expect(none.status).toBe(403);
    const nullOrigin = await call(
      req(PREFERENCES_PATH, {
        body: form(base, row.unsubscribe_token),
        headers: { origin: 'null', 'sec-fetch-site': 'cross-site', 'content-type': 'application/x-www-form-urlencoded' },
      }),
    );
    expect(nullOrigin.status).toBe(403);
    expect(rows()[0]).toMatchObject({ region: before.region, target_group: before.target_group });
  });

  it('Referrer-Policy same-origin 문서의 Origin: null + Sec-Fetch-Site: same-origin 은 통과한다', async () => {
    const { call, rows, row } = await verified();
    const res = await call(
      req(PREFERENCES_PATH, {
        method: 'POST',
        headers: { origin: 'null', 'sec-fetch-site': 'same-origin', 'content-type': 'application/x-www-form-urlencoded' },
        body: form({ region: '인천', target_group: 'worker', benefit_types: 'cash' }, row.unsubscribe_token).toString(),
      }),
    );
    expect(res.status).toBe(200);
    expect(rows()[0].region).toBe('인천');
  });

  it('허니팟이 채워지면 성공처럼 응답하되 저장하지 않는다', async () => {
    const { call, rows, row } = await verified();
    const res = await call(
      req(PREFERENCES_PATH, { body: form({ region: '제주', target_group: 'worker', benefit_types: 'cash', website: 'http://spam' }, row.unsubscribe_token) }),
    );
    expect(res.status).toBe(200);
    expect(rows()[0]).toMatchObject({ region: '서울', target_group: 'worker,parent', benefit_types: 'cash,housing' });
  });

  it('없는 토큰·잘못된 토큰 POST 는 404/400 이고 다른 행을 건드리지 않는다', async () => {
    const { call, rows, row } = await verified();
    const other = await call(
      req(PREFERENCES_PATH, { body: form({ region: '제주', target_group: 'worker' }, 'a'.repeat(64)) }),
    );
    expect(other.status).toBe(404);
    expect((await call(req(PREFERENCES_PATH, { body: form({ region: '제주', target_group: 'worker' }, 'bad') }))).status).toBe(400);
    expect(rows()[0]).toMatchObject({ region: '서울', target_group: 'worker,parent' });
  });
});

describe('메일·안내 화면의 알림 조건 변경 링크', () => {
  it('인증 메일과 인증 완료 화면에 /preferences 링크가 있고, 일일 알림 템플릿도 토큰 링크를 넣는다', async () => {
    const s = setup();
    await s.call(req('/api/subscribe', { json: { email: 'link@example.com', region: '서울', target_group: 'worker', benefit_types: 'cash' } }));
    const row = s.rows()[0];
    const mail = s.mb.sent[0];
    expect(mail.html).toContain(`/preferences?token=${row.unsubscribe_token}`);
    expect(mail.text).toContain(`알림 조건 변경: ${SITE}/preferences?token=${row.unsubscribe_token}`);
    expect(mail.html).toContain('/api/unsubscribe?token=');
    const done = await s.call(req('/api/verify', { method: 'POST', body: new URLSearchParams({ token: row.verify_token }) }));
    expect(await done.text()).toContain(`/preferences?token=${row.unsubscribe_token}`);
  });
});

describe('라우팅·마이그레이션 호환', () => {
  it('SUBSCRIBE_PATHS 와 wrangler.jsonc run_worker_first 에 /preferences 가 있다', () => {
    expect(SUBSCRIBE_PATHS).toContain(PREFERENCES_PATH);
    const cfg = readFileSync('wrangler.jsonc', 'utf8');
    expect(cfg).toContain(`"${PREFERENCES_PATH}"`);
  });

  it('0002 마이그레이션 전 DB 에서도 화면이 열리고 지역·대상만 저장한다', async () => {
    const db = legacyDb();
    const s = setup({}, db);
    await s.call(req('/api/subscribe', { json: { email: 'legacy@example.com', region: '서울', target_group: 'worker', benefit_types: 'cash' } }));
    const row = s.rows()[0];
    await s.call(req('/api/verify', { method: 'POST', body: new URLSearchParams({ token: row.verify_token }) }));
    const get = await s.call(req(`${PREFERENCES_PATH}?token=${row.unsubscribe_token}`));
    expect(get.status).toBe(200);
    const html = await get.text();
    expect(html).not.toContain('name="benefit_types"');
    expect(html).toContain('name="target_group"');
    const post = await s.call(
      req(PREFERENCES_PATH, { body: form({ region: '경기', target_group: ['youth', 'parent'], benefit_types: 'loan' }, row.unsubscribe_token) }),
    );
    expect(post.status).toBe(200);
    expect(s.rows()[0]).toMatchObject({ region: '경기', target_group: 'parent,youth' });
    expect(s.rows()[0].benefit_types).toBeUndefined();
  });
});
