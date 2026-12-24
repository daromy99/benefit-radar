import { describe, expect, it } from 'vitest';
import { conditionText, digestMail, verificationMail, type Digest } from '../src/lib/subscribe/mail';
import { SITE } from './sub-helpers';

const digest: Digest = {
  closingItems: [
    { id: 'bizinfo-1', title: '청년 월세 지원', agency: '국토교통부', endDate: '2026-12-08' },
  ],
  closingTotal: 1,
  newItems: [{ id: 'gov24-9', title: '소상공인 전기요금 지원', agency: '중소벤처기업부', endDate: null }],
  newTotal: 1,
};

const mail = () =>
  digestMail({
    to: 'a@example.com',
    siteUrl: SITE,
    unsubToken: 'u'.repeat(64),
    region: '서울',
    target: 'worker,parent',
    benefitTypes: 'cash,housing',
    digest,
    today: '2026-12-05',
    consentDate: '2026-12-01',
  });

describe('conditionText', () => {
  it('지역·대상(다중)·혜택 유형(다중) 라벨을 한 줄로 보여 준다', () => {
    expect(conditionText('서울', 'worker,parent', 'cash,housing')).toBe(
      '지역: 서울 · 대상: 직장인 · 육아·학부모 · 혜택: 현금·환급 · 주거',
    );
    expect(conditionText('전체', '전체')).toBe('지역: 전체 · 대상: 전체');
    expect(conditionText('전체', '전체', '전체')).toBe('지역: 전체 · 대상: 전체 · 혜택: 전체');
  });
});

describe('verificationMail', () => {
  it('선택한 다중 조건을 그대로 보여 준다', () => {
    const m = verificationMail({
      to: 'a@example.com',
      siteUrl: SITE,
      verifyToken: 'v'.repeat(64),
      unsubToken: 'u'.repeat(64),
      region: '전체',
      target: 'founder,senior',
      benefitTypes: 'loan',
    });
    expect(m.text).toContain('대상: 예비창업자 · 시니어');
    expect(m.text).toContain('혜택: 금융·대출');
    expect(m.html).toContain(`/api/verify?token=${'v'.repeat(64)}`);
  });
});

describe('digestMail (사이트 재유입)', () => {
  it('각 공고는 제목·기관·마감일만 보여 주고 사이트 상세(/grants/{id})로 연결한다', () => {
    const m = mail();
    expect(m.html).toContain(`href="${SITE}/grants/bizinfo-1"`);
    expect(m.html).toContain(`href="${SITE}/grants/gov24-9"`);
    expect(m.html).toContain('국토교통부');
    expect(m.html).toContain('마감 2026.12.08');
    expect(m.text).toContain(`${SITE}/grants/bizinfo-1`);
    expect(m.html).toContain('자격 조건·필요 서류');
  });

  it('원문 사이트(gov24·bizinfo) 대신 혜택레이더로만 보낸다', () => {
    const m = mail();
    for (const external of ['gov24.go.kr', 'bizinfo.go.kr', 'k-startup']) {
      expect(m.html).not.toContain(external);
      expect(m.text).not.toContain(external);
    }
  });

  it('하단에 전체 공고 보기·알림 조건 바꾸기·수신거부·알림 조건 변경 링크를 넣는다', () => {
    const m = mail();
    expect(m.html).toContain('이번 주 전체 공고 보기');
    expect(m.html).toContain(`href="${SITE}/"`);
    expect(m.html).toContain('알림 조건 바꾸기');
    expect(m.html).toContain(`href="${SITE}/preferences?token=${'u'.repeat(64)}"`);
    expect(m.text).toContain(`이번 주 전체 공고 보기: ${SITE}/`);
    expect(m.text).toContain(`알림 조건 바꾸기: ${SITE}/preferences?token=${'u'.repeat(64)}`);
    expect(m.html).toContain(`/api/unsubscribe?token=${'u'.repeat(64)}`);
    expect(m.html).toContain('알림 조건 변경');
    expect(m.text).toContain(`알림 조건 변경: ${SITE}/preferences?token=${'u'.repeat(64)}`);
    expect(m.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
  });

  it('수신 조건에 다중 대상·혜택 유형 라벨을 적는다', () => {
    const m = mail();
    expect(m.text).toContain('수신 조건 — 지역: 서울 · 대상: 직장인 · 육아·학부모 · 혜택: 현금·환급 · 주거 (수신 동의일 2026-12-01)');
  });
});
