import { describe, expect, it } from 'vitest';
import { runNotify, main } from '../scripts/notify';
import { buildDigest, matchesSubscriber } from '../src/lib/subscribe/digest';
import { createBrevoSender } from '../src/lib/subscribe/brevo';
import type { Subscriber } from '../src/lib/subscribe/types';
import { SITE, grant, mailbox, memDb } from './sub-helpers';

const TODAY = '2026-12-05';
const D3 = '2026-12-08';

function subscriber(over: Partial<Subscriber> = {}): Subscriber {
  return {
    id: 1, email: 'a@example.com', region: '서울', target_group: 'youth', benefit_types: '전체', verified: 1,
    verify_token: 'v'.repeat(64), unsubscribe_token: 'u'.repeat(64),
    created_at: '2026-12-01T00:00:00.000Z', verified_at: '2026-12-01T00:00:00.000Z',
    last_sent_at: null, last_notified_on: null, ...over,
  };
}

describe('matchesSubscriber', () => {
  it('특정 지역은 전국 공고 포함, 전국만 선택하면 전국 공고만', () => {
    const nat = grant({ regions: ['전국'] });
    const seoul = grant({ regions: ['서울'] });
    expect(matchesSubscriber(nat, '서울', 'youth')).toBe(true);
    expect(matchesSubscriber(seoul, '전국', 'youth')).toBe(false);
    expect(matchesSubscriber(seoul, '부산', 'youth')).toBe(false);
    expect(matchesSubscriber(seoul, '전체', '전체')).toBe(true);
    expect(matchesSubscriber(seoul, '서울', 'senior')).toBe(false);
  });

  it('다중 대상: 고른 대상 중 하나라도 공고에 있으면 통과', () => {
    const g = grant({ audiences: ['worker', 'parent'] });
    expect(matchesSubscriber(g, '전체', 'parent,senior')).toBe(true);
    expect(matchesSubscriber(g, '전체', 'worker,parent')).toBe(true);
    expect(matchesSubscriber(g, '전체', 'senior,youth')).toBe(false);
    expect(matchesSubscriber(g, '전체', '전체')).toBe(true);
  });

  it('다중 혜택 유형: 교집합이 있어야 통과, 전체는 통과, 공고에 유형이 없으면 제외', () => {
    const g = grant({ benefitTypes: ['housing', 'loan'] });
    expect(matchesSubscriber(g, '전체', '전체', 'cash,housing')).toBe(true);
    expect(matchesSubscriber(g, '전체', '전체', 'loan')).toBe(true);
    expect(matchesSubscriber(g, '전체', '전체', 'cash,voucher')).toBe(false);
    expect(matchesSubscriber(g, '전체', '전체', '전체')).toBe(true);
    expect(matchesSubscriber(grant({ benefitTypes: [] }), '전체', '전체', 'cash')).toBe(false);
  });
});

describe('buildDigest', () => {
  it('마감 D-3 와 새 공고만 담고, 없으면 null', () => {
    const g = [
      grant({ id: 'due', title: '마감임박', endDate: D3 }),
      grant({ id: 'due4', endDate: '2026-12-09' }),
      grant({ id: 'fresh', firstSeenAt: TODAY, endDate: '2026-12-30' }),
      grant({ id: 'old', firstSeenAt: '2026-11-01' }),
      grant({ id: 'otherregion', firstSeenAt: TODAY, regions: ['부산'] }),
      grant({ id: 'sample', firstSeenAt: TODAY, isSample: true }),
      grant({ id: 'removed', firstSeenAt: TODAY, lifecycle: 'removed' }),
      grant({ id: 'closedNew', firstSeenAt: TODAY, endDate: '2026-12-01' }),
    ];
    const d = buildDigest(subscriber(), g, TODAY)!;
    expect(d.closingItems.map((i) => i.id)).toEqual(['due']);
    expect(d.newItems.map((i) => i.id)).toEqual(['fresh']);
    expect(buildDigest(subscriber(), [grant({ id: 'old', firstSeenAt: '2026-11-01' })], TODAY)).toBeNull();
  });

  it('이미 알림 받은 날 이전에 등록된 공고는 새 공고에서 제외', () => {
    const g = [grant({ id: 'x', firstSeenAt: '2026-12-03' })];
    expect(buildDigest(subscriber({ last_notified_on: '2026-12-03' }), g, TODAY)).toBeNull();
    expect(buildDigest(subscriber({ last_notified_on: '2026-12-02' }), g, TODAY)?.newItems).toHaveLength(1);
  });

  it('섹션당 최대 10건, 총건수는 유지', () => {
    const g = Array.from({ length: 13 }, (_, i) => grant({ id: `n${i}`, firstSeenAt: TODAY }));
    const d = buildDigest(subscriber(), g, TODAY)!;
    expect(d.newItems).toHaveLength(10);
    expect(d.newTotal).toBe(13);
  });

  it('저장된 혜택 유형(benefit_types)으로도 거른다', () => {
    const g = [
      grant({ id: 'cash', firstSeenAt: TODAY, benefitTypes: ['cash'] }),
      grant({ id: 'housing', firstSeenAt: TODAY, benefitTypes: ['housing'] }),
    ];
    const d = buildDigest(subscriber({ benefit_types: 'housing,loan' }), g, TODAY)!;
    expect(d.newItems.map((i) => i.id)).toEqual(['housing']);
    // 구버전 행(benefit_types 없음)은 전체로 본다
    expect(buildDigest(subscriber(), g, TODAY)!.newItems).toHaveLength(2);
    // 대상·혜택 유형을 함께 걸어도 동작
    expect(buildDigest(subscriber({ benefit_types: 'cash', target_group: 'senior' }), g, TODAY)).toBeNull();
  });
});

describe('runNotify', () => {
  const grants = [grant({ id: 'due', endDate: D3 })];
  const base = { today: TODAY, siteUrl: SITE, grants, maxPerRun: 240, log: () => {}, sleep: async () => {} };

  async function seeded(subs: Array<Partial<Subscriber> & { email: string }>) {
    const db = memDb();
    for (const s of subs) {
      const v = subscriber(s);
      db.raw
        .prepare('INSERT INTO subscribers (email, region, target_group, benefit_types, verified, verify_token, unsubscribe_token, created_at, verified_at, last_notified_on) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(v.email, v.region, v.target_group, v.benefit_types ?? '전체', v.verified, `v${s.email}`.padEnd(64, '0'), `u${s.email}`.padEnd(64, '0'), v.created_at, v.verified_at, v.last_notified_on);
    }
    return db;
  }

  it('인증된 구독자 중 내용 있는 사람에게만 1통, 수신거부 링크 포함, last_notified_on 기록', async () => {
    const db = await seeded([
      { email: 'match@example.com' },
      { email: 'nomatch@example.com', region: '부산' },
      { email: 'unverified@example.com', verified: 0 },
    ]);
    const mb = mailbox();
    const r = await runNotify({ ...base, dryRun: false, db, sendMail: mb.send });
    expect(r).toMatchObject({ eligible: 2, sent: 1, failed: 0 });
    expect(mb.sent.map((m) => m.to)).toEqual(['match@example.com']);
    expect(mb.sent[0].html).toContain('/api/unsubscribe?token=');
    expect(mb.sent[0].subject).toContain('마감 D-3 1건');
    const row = db.raw.prepare("SELECT last_notified_on FROM subscribers WHERE email = 'match@example.com'").get() as { last_notified_on: string };
    expect(row.last_notified_on).toBe(TODAY);
    // 같은 날 재실행해도 중복 발송 없음 (하루 1통)
    const again = await runNotify({ ...base, dryRun: false, db, sendMail: mb.send });
    expect(again.sent).toBe(0);
    expect(mb.sent).toHaveLength(1);
  });

  it('dry-run 은 발송·DB 쓰기를 하지 않는다', async () => {
    const db = await seeded([{ email: 'match@example.com' }]);
    const mb = mailbox();
    const r = await runNotify({ ...base, dryRun: true, db, sendMail: mb.send });
    expect(r.wouldSend).toBe(1);
    expect(mb.sent).toHaveLength(0);
    expect(db.raw.prepare('SELECT last_notified_on FROM subscribers').get()).toEqual({ last_notified_on: null });
  });

  it('일일 상한을 넘으면 이월하고 마킹하지 않는다', async () => {
    const db = await seeded([{ email: 'a@example.com' }, { email: 'b@example.com' }]);
    const mb = mailbox();
    const r = await runNotify({ ...base, maxPerRun: 1, dryRun: false, db, sendMail: mb.send });
    expect(r).toMatchObject({ sent: 1, deferred: 1 });
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM subscribers WHERE last_notified_on IS NULL').get()).toEqual({ n: 1 });
  });

  it('발송 실패한 사람은 마킹하지 않아 다음 실행에서 재시도', async () => {
    const db = await seeded([{ email: 'a@example.com' }]);
    const r = await runNotify({ ...base, dryRun: false, db, sendMail: async () => { throw new Error('x'); } });
    expect(r.failed).toBe(1);
    expect(db.raw.prepare('SELECT last_notified_on FROM subscribers').get()).toEqual({ last_notified_on: null });
  });

  it('오래된 미인증 신청과 만료 레이트리밋을 정리', async () => {
    const db = await seeded([{ email: 'old@example.com', verified: 0, created_at: '2026-11-20T00:00:00.000Z' }]);
    db.raw.prepare("INSERT INTO rate_limits VALUES ('k', 1, 1)").run();
    await runNotify({ ...base, dryRun: false, db, sendMail: mailbox().send });
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM subscribers').get()).toEqual({ n: 0 });
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM rate_limits').get()).toEqual({ n: 0 });
  });
});

describe('main (시크릿 없이)', () => {
  it('--dry-run 은 BREVO_API_KEY 없이 샘플 구독자로 동작', async () => {
    expect(await main(['--dry-run'], {})).toBe(0);
  }, 60_000);
  it('실발송 모드에서 BREVO_API_KEY 가 없으면 건너뛰고 0 종료', async () => {
    expect(await main([], {})).toBe(0);
  }, 60_000);
});

describe('createBrevoSender', () => {
  it('Brevo 요청 형식과 api-key 헤더, 실패 시 status 포함 오류', async () => {
    let captured: { url: string; init: RequestInit } | undefined;
    const ok = createBrevoSender({
      apiKey: 'k', senderEmail: 'noreply@mybenefitradar.com',
      fetchImpl: (async (url: string, init: RequestInit) => ((captured = { url, init }), new Response('{}', { status: 201 }))) as typeof fetch,
    });
    await ok({ to: 'a@example.com', subject: 's', html: '<p>h</p>', text: 't', headers: { 'List-Unsubscribe': '<x>' } });
    const body = JSON.parse(captured!.init.body as string);
    expect(captured!.url).toBe('https://api.brevo.com/v3/smtp/email');
    expect((captured!.init.headers as Record<string, string>)['api-key']).toBe('k');
    expect(body).toMatchObject({ to: [{ email: 'a@example.com' }], subject: 's', headers: { 'List-Unsubscribe': '<x>' } });
    const bad = createBrevoSender({ apiKey: 'k', senderEmail: 'a@b.co', fetchImpl: (async () => new Response('{}', { status: 401 })) as typeof fetch });
    await expect(bad({ to: 'a@example.com', subject: 's', html: '', text: '' })).rejects.toMatchObject({ status: 401 });
  });
});
