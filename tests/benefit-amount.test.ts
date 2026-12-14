import { describe, expect, it } from 'vitest';
import { extractBenefit, extractBenefitAmount, formatKrw, parseKrw } from '../src/lib/benefit-amount';

describe('formatKrw', () => {
  it('만원·억원 단위로 읽기 쉽게 바꾼다', () => {
    expect(formatKrw(1_000_000)).toBe('100만원');
    expect(formatKrw(2_000_000)).toBe('200만원');
    expect(formatKrw(50_000_000)).toBe('5,000만원');
    expect(formatKrw(1_000_000_00)).toBe('1억원');
    expect(formatKrw(350_000_000)).toBe('3.5억원');
  });

  it('만원 단위로 떨어지지 않으면 원 단위로 둔다', () => {
    expect(formatKrw(3_000)).toBe('3,000원');
    expect(formatKrw(105_000_000)).toBe('10,500만원');
  });

  it('0 이하는 빈 문자열', () => {
    expect(formatKrw(0)).toBe('');
    expect(formatKrw(-1)).toBe('');
    expect(formatKrw(Number.NaN)).toBe('');
  });
});

describe('parseKrw', () => {
  it('천·만·백만·천만·억 단위를 원으로 환산한다', () => {
    expect(parseKrw('3,000원')).toBe(3000);
    expect(parseKrw('2,000천원')).toBe(2_000_000);
    expect(parseKrw('110만원')).toBe(1_100_000);
    expect(parseKrw('50백만원')).toBe(50_000_000);
    expect(parseKrw('5천만원')).toBe(50_000_000);
    expect(parseKrw('3.5억원')).toBe(350_000_000);
    expect(parseKrw('86백만 원')).toBe(86_000_000);
  });

  it('금액이 없으면 null', () => {
    expect(parseKrw('지원합니다')).toBeNull();
  });
});

describe('extractBenefitAmount — 명백한 수혜 금액만 뽑는다', () => {
  it('월·최대·인당 같은 한정어를 함께 살린다', () => {
    expect(
      extractBenefitAmount({
        headline: '청년 어업인 정착 지원',
        summary3: ['수산업경영 경력에 따라 1년차 월 110만원, 2년차 월 100만원의 지원금이 차등 지원됩니다.'],
      }),
    ).toBe('월 110만원');
    expect(
      extractBenefitAmount({ headline: '', summary3: ['업체당 검사비용을 최대 200만원 이내로 지원합니다.'] }),
    ).toBe('최대 200만원');
    expect(
      extractBenefitAmount({ summary3: ['기업에게 청년 1인당 1년간 최대 720만원의 인건비를 지원하는 사업입니다.'] }),
    ).toBe('최대 720만원');
  });

  it('숫자 표기는 만원·억원 단위로 정리한다', () => {
    expect(extractBenefitAmount({ summary3: ['기업 당 1백만원을 지원합니다.'] })).toBe('기업당 100만원');
    expect(extractBenefitAmount({ summary3: ['세대별 15,000천원의 자립지원금이 지급됩니다.'] })).toBe('세대별 1,500만원');
  });

  it('사업비·예산·매출 문장의 숫자는 수혜액으로 쓰지 않는다', () => {
    expect(
      extractBenefitAmount({ summary3: ['당기매출액 500억원 미만인 중소기업을 대상으로 합니다.'] }),
    ).toBeNull();
    expect(
      extractBenefitAmount({ summary3: ['총 사업비 20억원을 투입해 지원합니다.'] }),
    ).toBeNull();
  });

  it('대출·융자·보증 한도는 혜택 금액처럼 보여 주지 않는다', () => {
    expect(
      extractBenefitAmount({ summary3: ['업체당 5천만원 이내의 특례보증을 지원하며 예산 소진시까지 신청할 수 있습니다.'] }),
    ).toBeNull();
    expect(
      extractBenefitAmount({ summary3: ['점포시설개선 또는 운영자금을 업체당 5천만원 이내로 지원합니다.'] }),
    ).toBeNull();
  });

  it('대출 유형만 있는 공고는 한도액을 혜택으로 쓰지 않는다', () => {
    expect(
      extractBenefitAmount({
        summary3: ['업체당 7천만원 이내의 대출한도에 대해 2%를 지원합니다.'],
        benefitTypes: ['loan'],
      }),
    ).toBeNull();
    expect(
      extractBenefitAmount({
        summary3: ['청년에게 월 30만원을 지급합니다.'],
        benefitTypes: [],
      }),
    ).toBe('월 30만원');
  });

  it('이하·미만 같은 기준선 금액은 수혜액이 아니다', () => {
    expect(extractBenefitAmount({ summary3: ['연 소득 3,000만원 이하 가구를 지원합니다.'] })).toBeNull();
    expect(extractBenefitAmount({ summary3: ['지원 대상은 5억원 미만 기업입니다.'] })).toBeNull();
  });

  it('지원·지급 문장이 아니면 금액을 뽑지 않는다', () => {
    expect(extractBenefitAmount({ headline: '2026년 사업 안내', summary3: ['총 3개 지자체가 참여합니다.'] })).toBeNull();
  });

  it('30억원을 넘는 금액은 개인·기업 수혜액이 아니라 사업 규모로 본다', () => {
    expect(extractBenefitAmount({ summary3: ['400,000만원을 들여 교복을 지원합니다.'] })).toBeNull();
    expect(extractBenefitAmount({ summary3: ['기업당 최대 20억원을 지원합니다.'] })).toBe('최대 20억원');
  });

  it('요약이 없으면 null (억지 추측 금지)', () => {
    expect(extractBenefitAmount({})).toBeNull();
    expect(extractBenefitAmount({ headline: '지원사업 공고', summary3: [] })).toBeNull();
  });
});

describe('extractBenefit — 비금액 라벨 · 비용 분리 · 한도 (이슈 #38)', () => {
  const eb = (s: string, headline?: string) => extractBenefit({ headline, summary3: [s] });
  it('비금액 라벨', () => {
    expect(eb('청년에게 노트북을 무상 대여합니다.').label).toBe('무상 대여');
    expect(eb('문화시설 무료 이용권을 드립니다.').label).toBe('무료 이용권');
    expect(eb('수업료를 전액 지원합니다.').label).toBe('전액 지원');
  });
  it('화순군 청년하우스: 혜택 라벨 + 입주 부담 분리', () => {
    const r = eb('', '사업내용 : 보증금 50만원, 임대료 월 1만원 거주 공간 제공');
    expect(r.amount).toBeNull();
    expect(r.label).toBe('주거 공간 제공');
    expect(r.cost).toBe('보증금 50만원 · 월 1만원');
  });
  it('지원이 붙지 않은 보증금·임대료는 혜택 금액이 아니라 cost', () => {
    const r = eb('보증금 50만원, 임대료 월 1만원의 거주 공간을 지원합니다.');
    expect(r.amount).toBeNull();
    expect(r.cost).toBe('보증금 50만원 · 월 1만원');
  });
  it('지원이 붙으면 혜택 유지', () => {
    expect(eb('본인부담금 최대 60만원 지원').amount).toBe('최대 60만원');
    expect(eb('청년 월세를 월세 20만원 지원합니다.')).toMatchObject({ amount: '월세 20만원', cost: null });
  });
  it('입주 비용 맥락이 없으면 cost 없음', () => {
    expect(eb('최대 100만원을 지원합니다.').cost).toBeNull();
  });
  it('한도 → 최대', () => {
    expect(eb('연 10만원 한도로 지원합니다.').amount).toBe('최대 연 10만원');
    expect(eb('월 20만원 한도 내에서 지원합니다.').amount).toBe('최대 월 20만원');
    expect(eb('대출 한도 5천만원을 지원합니다.').amount).toBeNull();
  });
  it('제목·헤드라인·요약에서 비금액 혜택 라벨을 뽑는다', () => {
    const lab = (o: Parameters<typeof extractBenefit>[0]) => extractBenefit(o).label;
    expect(lab({ title: '청년 사무 공간 입주기업 모집' })).toBe('입주 공간 제공');
    expect(lab({ headline: '입주 공간을 마련해 드립니다' })).toBe('입주 공간 제공');
    expect(lab({ title: '공공임대 입주자 모집' })).toBe('주거 지원');
    expect(lab({ summary3: ['주거비 부담을 덜어 줍니다'] })).toBe('주거 지원');
    expect(lab({ title: '해외 박람회 참가기업 모집' })).toBe('전시회 참가 지원');
    expect(lab({ title: '창업 아카데미 교육생 모집' })).toBe('교육·컨설팅 제공');
    expect(lab({ summary3: ['전문가 컨설팅을 제공합니다'] })).toBe('교육·컨설팅 제공');
    expect(lab({ title: '청년 인턴십 참여자 모집' })).toBe('일자리 지원');
    expect(lab({ headline: '우수 일자리 연계' })).toBe('일자리 지원');
    expect(lab({ title: '청년 정착 지원 사업' })).toBe('정착 지원');
    expect(lab({ title: '학습비 신청 안내' })).toBe('교육비 지원');
    expect(lab({ summary3: ['교육비를 돕습니다'] })).toBe('교육비 지원');
    expect(lab({ title: '경로당 냉난방 개선' })).toBe('시설·장비 지원');
    expect(lab({ title: '난임 시술비 안내' })).toBe('의료비 지원');
    expect(lab({ summary3: ['의료비를 돕습니다'] })).toBe('의료비 지원');
  });
  it('규칙에 안 걸리면 benefitTypes 기본 문구, 그것도 없으면 null', () => {
    const lab = (types: Parameters<typeof extractBenefit>[0]['benefitTypes']) => extractBenefit({ title: '안내', benefitTypes: types }).label;
    expect(lab(['housing'])).toBe('주거 지원');
    expect(lab(['voucher'])).toBe('교육·바우처 지원');
    expect(lab(['startup'])).toBe('창업 지원');
    expect(lab(['cash'])).toBe('현금·환급 지원');
    expect(lab(['loan'])).toBeNull();
    expect(lab([])).toBeNull();
  });
  it('기존 extractBenefitAmount 는 그대로', () => {
    expect(extractBenefitAmount({ summary3: ['보증금 50만원, 임대료 월 1만원의 거주 공간을 지원합니다.'] })).toBe('보증금 50만원 · 월 1만원');
  });
});
