import { describe, expect, it } from 'vitest';
import {
  compareRepresentative,
  findGroupRepresentatives,
  indexableGrantIds,
  isDuplicateGroupVariant,
  isIndexEligibleGrant,
  type DedupeGrantLike,
} from '../src/lib/dedupe';

const TODAY = '2026-12-18';

/** 내용 합계 200자(얇음 기준 통과)인 기본 후보. */
function grant(over: Partial<DedupeGrantLike> & { id: string }): DedupeGrantLike {
  return {
    groupKey: '산모신생아건강관리지원',
    lifecycle: 'active',
    indexable: true,
    period: { kind: 'always', startDate: null, endDate: null, rawText: '상시 신청' },
    regions: ['서울'],
    regionDetail: '강남구',
    verifiedAt: '2026-12-18',
    lastSeenAt: '2026-12-18',
    summary3: ['가'.repeat(70), '나'.repeat(70), '다'.repeat(60)],
    eligibility: [],
    documents: [],
    ...over,
  };
}

describe('isIndexEligibleGrant', () => {
  it('활성·indexable·내용 200자 이상만 색인 후보다', () => {
    expect(isIndexEligibleGrant(grant({ id: 'a' }), TODAY)).toBe(true);
    expect(isIndexEligibleGrant(grant({ id: 'b', indexable: false }), TODAY)).toBe(false);
    expect(isIndexEligibleGrant(grant({ id: 'c', lifecycle: 'removed' }), TODAY)).toBe(false);
    expect(isIndexEligibleGrant(grant({ id: 'd', summary3: ['가', '나', '다'] }), TODAY)).toBe(false);
  });

  it('마감된 공고는 색인 후보에서 뺀다 (마감일 경과·마감 문구·지난 연도 문구)', () => {
    const expired = grant({
      id: 'expired',
      period: { kind: 'fixed', startDate: '2026-11-01', endDate: '2026-12-10', rawText: '2026.11.1 ~ 2026.12.10' },
    });
    expect(isIndexEligibleGrant(expired, TODAY)).toBe(false);
    expect(isIndexEligibleGrant(expired, '2026-12-01')).toBe(true);

    // 저장된 kind 가 옛 파싱 결과(예산소진시)여도 기간 문구가 마감을 뜻하면 마감으로 본다
    const closedText = grant({
      id: 'closed-text',
      period: { kind: 'budget', startDate: null, endDate: null, rawText: '2026. 3월 중 ~ 12. 11. 선착순 접수(현재 접수 마감-예산소진)' },
    });
    expect(isIndexEligibleGrant(closedText, TODAY)).toBe(false);

    // 지난 연도만 적힌 문구는 해가 바뀌면 마감으로 본다
    const pastYear = grant({
      id: 'past-year',
      period: { kind: 'budget', startDate: null, endDate: null, rawText: '2026. 1. ~ 12. 예산 소진 시까지' },
    });
    expect(isIndexEligibleGrant(pastYear, TODAY)).toBe(true);
    expect(isIndexEligibleGrant(pastYear, '2027-01-01')).toBe(false);

    // '26년 선착순 마감완료'는 연도와 무관하게 마감 문구로 본다
    const closedDone = grant({
      id: 'closed-done',
      period: { kind: 'budget', startDate: null, endDate: null, rawText: '2026.4.~ 9. 매월 1~10일 신청 ※ 26년 선착순 마감완료' },
    });
    expect(isIndexEligibleGrant(closedDone, TODAY)).toBe(false);
  });
});

describe('대표 1장 선정 기준', () => {
  it('전국 공고를 지역 변형보다 우선한다', () => {
    const national = grant({ id: 'z-national', regions: ['전국'], regionDetail: null });
    const local = grant({ id: 'a-local', regions: ['서울'], regionDetail: '강남구' });
    const reps = findGroupRepresentatives([local, national], TODAY);
    expect(reps.get('산모신생아건강관리지원')?.id).toBe('z-national');
  });

  it('전국이 없으면 지역 상세(시·군·구)가 없는 광역 공고를 우선한다', () => {
    const province = grant({ id: 'z-province', regions: ['경기'], regionDetail: null });
    const city = grant({ id: 'a-city', regions: ['경기'], regionDetail: '수원시' });
    const reps = findGroupRepresentatives([city, province], TODAY);
    expect(reps.get('산모신생아건강관리지원')?.id).toBe('z-province');
  });

  it('같은 범위면 본문(자격·서류·요약)이 더 충실한 공고를 고른다', () => {
    const short = grant({ id: 'a-short' });
    const long = grant({ id: 'z-long', documents: ['추가 서류 안내 문장입니다.'] });
    expect(compareRepresentative(long, short)).toBeLessThan(0);
    const reps = findGroupRepresentatives([short, long], TODAY);
    expect(reps.get('산모신생아건강관리지원')?.id).toBe('z-long');
  });

  it('본문 길이도 같으면 더 최근에 확인된 공고를 고른다', () => {
    const older = grant({ id: 'a-older', verifiedAt: '2026-12-16', lastSeenAt: '2026-12-16' });
    const newer = grant({ id: 'z-newer', verifiedAt: '2026-12-18' });
    const reps = findGroupRepresentatives([older, newer], TODAY);
    expect(reps.get('산모신생아건강관리지원')?.id).toBe('z-newer');
  });

  it('모두 같으면 id 오름차순으로 빌드마다 같은 결과를 낸다', () => {
    const first = grant({ id: 'gov24-100' });
    const second = grant({ id: 'gov24-200' });
    expect(findGroupRepresentatives([second, first], TODAY).get('산모신생아건강관리지원')?.id).toBe('gov24-100');
    expect(findGroupRepresentatives([first, second], TODAY).get('산모신생아건강관리지원')?.id).toBe('gov24-100');
  });

  it('색인 후보가 아닌 공고(비indexable·removed·얇음)는 대표가 되지 않는다', () => {
    const eligible = grant({ id: 'z-eligible' });
    const notIndexable = grant({ id: 'a-not-indexable', indexable: false, documents: ['가'.repeat(200)] });
    const removed = grant({ id: 'b-removed', lifecycle: 'removed', documents: ['가'.repeat(200)] });
    const thin = grant({ id: 'c-thin', summary3: ['짧', '', ''], eligibility: [], documents: [] });
    const reps = findGroupRepresentatives([notIndexable, removed, thin, eligible], TODAY);
    expect(reps.get('산모신생아건강관리지원')?.id).toBe('z-eligible');
  });
});

describe('indexableGrantIds', () => {
  it('같은 groupKey에서는 대표 1장만 남기고 나머지 지역 변형은 뺀다', () => {
    const a = grant({ id: 'gov24-a', regions: ['부산'], regionDetail: '수영구' });
    const b = grant({ id: 'gov24-b', regions: ['전국'], regionDetail: null });
    const c = grant({ id: 'gov24-c', regions: ['경기'], regionDetail: '수원시' });
    const ids = indexableGrantIds([a, b, c], TODAY);
    expect([...ids]).toEqual(['gov24-b']);
    const reps = findGroupRepresentatives([a, b, c], TODAY);
    expect(isDuplicateGroupVariant(b, reps)).toBe(false);
    expect(isDuplicateGroupVariant(a, reps)).toBe(true);
  });

  it('groupKey가 다르거나 비어 있으면 서로 묶지 않는다', () => {
    const one = grant({ id: 'one', groupKey: '사업A' });
    const two = grant({ id: 'two', groupKey: '사업B' });
    const empty1 = grant({ id: 'empty1', groupKey: '' });
    const empty2 = grant({ id: 'empty2', groupKey: '' });
    const ids = indexableGrantIds([one, two, empty1, empty2], TODAY);
    expect(ids.has('one')).toBe(true);
    expect(ids.has('two')).toBe(true);
    expect(ids.has('empty1')).toBe(true);
    expect(ids.has('empty2')).toBe(true);
  });

  it('이미 색인 불가능한 공고는 다시 들어오지 않는다', () => {
    const rep = grant({ id: 'rep' });
    const dup = grant({ id: 'z-dup', regions: ['경기'], regionDetail: '수원시' });
    const thin = grant({ id: 'thin', summary3: ['짧', '', ''] });
    const ids = indexableGrantIds([rep, dup, thin], TODAY);
    expect(ids.has('rep')).toBe(true);
    expect(ids.has('dup')).toBe(false);
    expect(ids.has('thin')).toBe(false);
  });
});
