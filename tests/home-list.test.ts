import { describe, expect, it } from 'vitest';
import { groupDisplayTitle, listCountLabel, moreLabel } from '../src/lib/group';
import { extractBenefitAmount } from '../src/lib/benefit-amount';

describe('listCountLabel', () => {
  it('묶음이 있으면 사업 수를 병기', () => {
    expect(listCountLabel(11334, 9085)).toBe('총 11,334건 (9,085개 사업으로 묶음)');
  });
  it('묶음이 없으면 건수만', () => {
    expect(listCountLabel(11334, 11334)).toBe('총 11,334건');
    expect(listCountLabel(0, 0)).toBe('총 0건');
  });
  it('24 + 남은 수 = 사업 수', () => {
    const groups = 9085;
    const remaining = groups - 24;
    expect(moreLabel(remaining, true)).toBe('더 보기 (9,061개 사업 남음)');
    expect(24 + remaining).toBe(groups);
    expect(moreLabel(5, false)).toBe('더 보기 (5개 남음)');
  });
});

describe('groupDisplayTitle', () => {
  it.each([
    ['[강원] 강릉시 2027년 청년어촌정착지원 사업 모집 공고', '2027년 청년어촌정착지원 사업 모집 공고'],
    ['[경남] 김해시 2027년 청년창업농 맞춤형 지원사업 공모계획 공고', '2027년 청년창업농 맞춤형 지원사업 공모계획 공고'],
    ['서구 청년 자격증 응시료 지원', '청년 자격증 응시료 지원'],
    ['화순군 청년하우스 입주 신청', '청년하우스 입주 신청'],
    ['[도봉구청년창업센터] 2027년 신규 입주기업 모집', '[도봉구청년창업센터] 2027년 신규 입주기업 모집'],
    ['2027년 서울영커리언스 인턴십 참여기업 모집 수정 공고', '2027년 서울영커리언스 인턴십 참여기업 모집 수정 공고'],
  ])('%s', (input, expected) => {
    expect(groupDisplayTitle(input)).toBe(expected);
  });
  it('4자 미만이 되면 원제목 유지', () => {
    expect(groupDisplayTitle('강릉시 지원')).toBe('강릉시 지원');
  });
});

describe('extractBenefitAmount — 주거·비율·결합', () => {
  const ex = (s: string) => extractBenefitAmount({ summary3: [s] });
  it('보증금·임대료 주거 지원 (실제 데이터 문장)', () => {
    expect(ex('보증금 50만원, 임대료 월 1만원의 거주 공간을 지원합니다.')).toBe('보증금 50만원 · 월 1만원');
  });
  it('최대 N% 비율 지원', () => {
    expect(ex('청년 월세의 최대 50%를 지원합니다.')).toBe('최대 50%');
  });
  it('한정어 확장: 월세', () => {
    expect(ex('청년 월세를 월세 20만원 지원합니다.')).toBe('월세 20만원');
  });
  it('24자 초과 결합은 첫 금액만', () => {
    expect(ex('입주 시 임대보증금 1,000만원, 임대료 월 100만원의 주택을 지원합니다.')).toBe('임대보증금 1,000만원 · 월 100만원');
    expect(ex('입주 시 임대보증금 1,500만원, 임대료 월 100만원의 주택을 지원합니다.')).toBe('임대보증금 1,500만원 · 월 100만원');
    expect(ex('입주 시 임대보증금 1,234만원, 임대료 월 100만원의 주택을 지원합니다.')).toBe('임대보증금 1,234만원 · 월 100만원'); // 24자 이하
    expect(ex('입주 시 임대보증금 12,345만원, 임대료 매월 100만원의 주택을 지원합니다.')).toBe('임대보증금 12,345만원'); // 25자 → 첫 금액만
  });
  it('회귀: 비수혜 문장은 null', () => {
    expect(ex('본인 부담 보증금 500만원을 지원합니다.')).toBeNull();
    expect(ex('연 소득 3,000만원 이하 가구를 지원합니다.')).toBeNull();
    expect(ex('업체당 5천만원 이내 특례보증을 지원합니다.')).toBeNull();
    expect(ex('총 사업비 20억원을 지원합니다.')).toBeNull();
    expect(ex('이자율 3.5%를 지원합니다.')).toBeNull();
    expect(ex('임대보증금 500만원을 지원합니다.')).toBe('임대보증금 500만원'); // 보증금 자체가 주거 맥락
    expect(ex('특례보증 보증금 500만원을 지원합니다.')).toBeNull(); // 금융 보증
    expect(ex('1인당 최대 5만 원의 도서구입비를 실비로 지원하며 자부담 50%가 필수입니다.')).toBe('최대 5만원');
    expect(ex('자부담 50%가 필수이며 1인당 최대 5만원을 지원합니다.')).toBe('최대 5만원');
    expect(ex('자부담 100만원이 필요하며 최대 5만원을 지원합니다.')).toBe('최대 5만원');
    expect(ex('아동 1명 최대 360만 원, 2명 540만 원의 민간아이돌봄서비스 이용 비용을 지원합니다.')).toBe('최대 360만원');
    expect(ex('산전관리비는 최대 20만원, 자연분만비는 최대 40만원, 제왕절개비는 최대 80만원까지 현금으로 지원합니다.')).toBe('최대 20만원');
    expect(ex('입원치료비 본인부담금을 월 10만 원 이내, 연 3회 30만 원 상한으로 지원합니다.')).toBe('월 10만원');
    expect(ex('통합복지카드 신규 신청자에게 신규 발급수수료 4,000원을 지원합니다.')).toBe('4,000원');
    expect(ex('시술비 및 시술 관련 검사비의 본인부담금을 최대 60만원까지 1회 지원합니다.')).toBe('최대 60만원');
    expect(ex('같은 기업당 재단보증금액 2억원 이내로 지원합니다.')).toBeNull();
    expect(ex('가정위탁아동 1인당 월 30만원에서 50만원 이상을 연령별로 차등 지원합니다.')).toBe('월 30만원');
    expect(ex('학생 자부담금 10,000원을 지원합니다.')).toBeNull();
    expect(ex('지원 대상은 5억원 미만 기업입니다.')).toBeNull();
    expect(ex('400,000만원을 들여 교복을 지원합니다.')).toBeNull();
    expect(ex('보증금 50만원, 임대료 월 1만원의 거주 공간을 지원합니다.')).toBe('보증금 50만원 · 월 1만원');
  });
});
