import { describe, expect, it } from 'vitest';
import { groupKey, normalizeTitle, seriesKey } from '../scripts/lib/dedup';
import { extractDates, mapAudiences, mapBenefitTypes, mapRegions, parseAmount, parsePeriod, splitLines, stripHtml } from '../scripts/lib/normalize';
import { getStatus } from '../src/lib/status';

describe('parsePeriod', () => {
  it('날짜 범위 (여러 표기)', () => {
    expect(parsePeriod('2026.12.01 ~ 2026.12.20')).toMatchObject({ kind: 'fixed', startDate: '2026-12-01', endDate: '2026-12-20' });
    expect(parsePeriod('20261201 ~ 20261220')).toMatchObject({ kind: 'fixed', startDate: '2026-12-01', endDate: '2026-12-20' });
    expect(parsePeriod('2026년 3월 5일 ~ 2026년 4월 1일')).toMatchObject({ startDate: '2026-03-05', endDate: '2026-04-01' });
    expect(parsePeriod('2026-12-20 ~ 2026-12-01')).toMatchObject({ startDate: '2026-12-01', endDate: '2026-12-20' });
  });
  it('상시·예산소진·미정 + rawText 보존', () => {
    expect(parsePeriod('상시 접수')).toMatchObject({ kind: 'always', rawText: '상시 접수' });
    expect(parsePeriod('연중')).toMatchObject({ kind: 'always' });
    expect(parsePeriod('예산 소진 시까지')).toMatchObject({ kind: 'budget' });
    expect(parsePeriod('2026.03.01 ~ 예산 소진 시까지', '2026-06-01')).toMatchObject({ kind: 'budget' });
    expect(parsePeriod('별도 공지')).toMatchObject({ kind: 'unknown', rawText: '별도 공지' });
    expect(parsePeriod('')).toMatchObject({ kind: 'unknown' });
    expect(parsePeriod(undefined)).toMatchObject({ kind: 'unknown' });
  });
  it('단일 날짜: 까지 → 마감일, 부터 → 시작일 / 존재하지 않는 날짜는 무시', () => {
    expect(parsePeriod('2026.12.31까지')).toMatchObject({ kind: 'fixed', startDate: null, endDate: '2026-12-31' });
    expect(parsePeriod('2026.12.01부터')).toMatchObject({ kind: 'fixed', startDate: '2026-12-01', endDate: null });
    expect(parsePeriod('2026.02.30 ~ 2026.03.10')).toMatchObject({ kind: 'fixed', endDate: '2026-03-10' });
  });
});

describe('parsePeriod — 두 자리 연도 표기', () => {
  it('아포스트로피 두 자리 연도(20YY 보정)와 연도 없는 종료일', () => {
    expect(parsePeriod("'26.7.1.~12.31.(하반기)")).toMatchObject({ kind: 'fixed', startDate: '2026-07-01', endDate: '2026-12-31' });
    expect(parsePeriod('’25.12.29.~ ’26.1.28.')).toMatchObject({ kind: 'fixed', startDate: '2025-12-29', endDate: '2026-01-28' });
    expect(parsePeriod("(1차) '25.2.24.~3.7.  (2차) '25.7.10.~7.18.")).toMatchObject({ kind: 'fixed', startDate: '2025-02-24', endDate: '2025-03-07' });
    expect(parsePeriod("'26. 2. 9. ~ 12. 31.(예산소진시 마감)")).toMatchObject({ kind: 'fixed', startDate: '2026-02-09', endDate: '2026-12-31' });
    expect(parsePeriod('’25. 7. 21.  ~ \'25. 11. 21')).toMatchObject({ kind: 'fixed', startDate: '2025-07-21', endDate: '2025-11-21' });
  });
  it('요일 괄호·따옴표 없는 두 자리 연도·한 학기 구분 표기', () => {
    expect(parsePeriod("'26. 2. 25.(수) ~ 6. 30.(화) / (2차) '26. 8. 10.(월) ~ 11.30.(월)")).toMatchObject({
      kind: 'fixed', startDate: '2026-02-25', endDate: '2026-06-30',
    });
    expect(parsePeriod("2026-1학기: '26. 2. 25.(수) ~ 3. 12.(목), 2026-2학기: '26. 8. 26.(수) ~ 9. 10.(목)")).toMatchObject({
      kind: 'fixed', startDate: '2026-02-25', endDate: '2026-03-12',
    });
    expect(parsePeriod('26.9.1.~26.9.18.')).toMatchObject({ kind: 'fixed', startDate: '2026-09-01', endDate: '2026-09-18' });
    expect(parsePeriod('26.1.29. ~ 2.13.')).toMatchObject({ kind: 'fixed', startDate: '2026-01-29', endDate: '2026-02-13' });
    expect(parsePeriod('상반기 공고(~26. 2. 4.)')).toMatchObject({ kind: 'fixed', startDate: null, endDate: '2026-02-04' });
    expect(parsePeriod("'26년 7월 1일 ~ '26년 12월 31일")).toMatchObject({ kind: 'fixed', startDate: '2026-07-01', endDate: '2026-12-31' });
  });
  it('연도 없는 종료일은 시작 연도를 물려받고 연말을 넘으면 이듬해로 본다', () => {
    expect(parsePeriod('2026. 8. 3.(월) ~ 9. 4.(금)')).toMatchObject({ kind: 'fixed', startDate: '2026-08-03', endDate: '2026-09-04' });
    expect(parsePeriod('2025.12.20. ~ 1. 5.')).toMatchObject({ kind: 'fixed', startDate: '2025-12-20', endDate: '2026-01-05' });
  });
  it('오탐 방지: 금액·전화번호·조항 번호·시각·월만 있는 표기는 날짜로 보지 않는다', () => {
    expect(parsePeriod('최대 1.5억원 (연 2.5%)')).toMatchObject({ kind: 'unknown' });
    expect(parsePeriod('문의 010.1234.5678 / 02-1234-5678')).toMatchObject({ kind: 'unknown' });
    expect(parsePeriod('제10.2.3조 제1.2.3항')).toMatchObject({ kind: 'unknown' });
    expect(parsePeriod('10.2.3.')).toMatchObject({ kind: 'unknown' });
    expect(parsePeriod('2026. 11. 30. 23:59')).toMatchObject({ kind: 'fixed', startDate: null, endDate: '2026-11-30' });
    expect(extractDates('2026. 11. 30. 23:59')).toEqual(['2026-11-30']);
    expect(parsePeriod("연간 4회('26. 1월, 4월, 상세일 공고문 참조)", '2026-06-01')).toMatchObject({ kind: 'unknown' });
    expect(parsePeriod("'26.1월 ~ 예산 소진 시까지", '2026-06-01')).toMatchObject({ kind: 'budget' });
    expect(parsePeriod("'25.1월중", '2025-06-01')).toMatchObject({ kind: 'unknown' });
  });
});

describe('parsePeriod — 마감 문구·지난 연도 (2027-01-01 기준)', () => {
  const TODAY = '2027-01-01';
  it('예산소진·선착순·상시가 함께 있어도 접수 마감·마감완료를 먼저 판정해 마감으로 본다', () => {
    const a = parsePeriod('2026. 3월 중 ~ 12. 11. 선착순 접수(현재 접수 마감-예산소진)', TODAY);
    expect(a).toMatchObject({ kind: 'closed', rawText: '2026. 3월 중 ~ 12. 11. 선착순 접수(현재 접수 마감-예산소진)' });
    expect(getStatus(a, TODAY)).toBe('closed');

    const b = parsePeriod('2026.4.~ 9.  매월 1~10일 신청 ※ 26년 선착순 마감완료', TODAY);
    expect(b).toMatchObject({ kind: 'closed' });
    expect(getStatus(b, TODAY)).toBe('closed');

    expect(parsePeriod('상시 신청(2026년 접수 마감)', TODAY)).toMatchObject({ kind: 'closed' });
    expect(parsePeriod('신청마감', TODAY)).toMatchObject({ kind: 'closed' });
  });
  it('아직 접수 중일 수 있는 표현은 마감으로 보지 않는다', () => {
    expect(parsePeriod('상시신청(예산 소진 시 사업종료)', TODAY)).toMatchObject({ kind: 'budget' });
    expect(parsePeriod('상시신청, 선착순 마감', TODAY)).toMatchObject({ kind: 'budget' });
    expect(parsePeriod('연중(예산소진시 조기마감)', TODAY)).toMatchObject({ kind: 'budget' });
    expect(parsePeriod('2027.1.1.~2027.2.28. (예산 소진 시 사업 종료)', TODAY)).toMatchObject({ kind: 'fixed', endDate: '2027-02-28' });
  });
  it('지난 연도만 적힌 문구는 해가 바뀌면 마감으로 본다 (올해 연도면 그대로)', () => {
    expect(parsePeriod('2026년 1월 ~ 예산 소진시까지', TODAY)).toMatchObject({ kind: 'closed' });
    expect(parsePeriod("'26년 3월 ~ 예산 소진시까지", TODAY)).toMatchObject({ kind: 'closed' });
    expect(parsePeriod('2026년 1월 ~ 예산 소진시까지', '2026-06-01')).toMatchObject({ kind: 'budget' });
    // 올해 연도가 함께 있으면 지난 연도가 아니다
    expect(parsePeriod('2026. 12 ~ 2027. 2 예산 소진 시', TODAY)).toMatchObject({ kind: 'budget' });
    // '2026년 기준'은 기간 연도로 보지 않는다
    expect(parsePeriod('매달 15일까지 제출(2026년 기준) (예산소진시 까지)', TODAY)).toMatchObject({ kind: 'budget' });
  });
});

describe('parseAmount', () => {
  it('한국어 금액 단위', () => {
    expect(parseAmount('최대 300만원')).toBe(3_000_000);
    expect(parseAmount('최대 2,000만원 (연 2%대 금리)')).toBe(20_000_000);
    expect(parseAmount('월 최대 20만원 (최대 12개월)')).toBe(200_000);
    expect(parseAmount('최대 1억 5천만원')).toBe(150_000_000);
    expect(parseAmount('5,000원')).toBe(5000);
    expect(parseAmount('무료')).toBeNull();
    expect(parseAmount(null)).toBeNull();
  });
});

describe('매핑', () => {
  it('지역: 시·도 + 시군구, 경기 광주시 오인 방지', () => {
    expect(mapRegions('서울특별시 강남구')).toEqual({ regions: ['서울'], regionDetail: '강남구' });
    expect(mapRegions('경기도 광주시')).toEqual({ regions: ['경기'], regionDetail: '광주시' });
    expect(mapRegions('전국').regions).toEqual(['전국']);
    expect(mapRegions('서울, 경기').regions).toEqual(['서울', '경기']);
    expect(mapRegions('충청북도 청주시').regions).toEqual(['충북']);
    expect(mapRegions('').regions).toEqual(['전국']);
  });
  it('전남광주통합특별시: 광주 자치구 → 광주, 시·군 → 전남, 전체 대상 → 전남+광주', () => {
    expect(mapRegions('전남광주통합특별시교육청').regions).toEqual(['전남', '광주']);
    expect(mapRegions('전남광주통합특별시').regions).toEqual(['전남', '광주']);
    expect(mapRegions('전남광주통합특별시 광산구')).toEqual({ regions: ['광주'], regionDetail: '광산구' });
    expect(mapRegions('전남광주통합특별시 순천시')).toEqual({ regions: ['전남'], regionDetail: '순천시' });
    expect(mapRegions('전남광주통합특별시광산구시설관리공단').regions).toEqual(['광주']);
    expect(mapRegions('서울특별시교육청').regions).toEqual(['서울']);
    expect(mapRegions('광주광역시').regions).toEqual(['광주']);
    expect(mapRegions('전라남도 여수시').regions).toEqual(['전남']);
  });
  it('대상·유형', () => {
    expect(mapAudiences('예비창업자 및 청년')).toEqual(['founder', 'youth']);
    expect(mapAudiences('소상공인')).toEqual(['business']);
    expect(mapBenefitTypes('현금 지급')).toEqual(['cash']);
    expect(mapBenefitTypes('융자(대출)')).toEqual(['loan']);
  });
  it('주거·보육 공고를 창업·사업화로 오분류하지 않는다', () => {
    // 실데이터 회귀: gov24-O00027400004 (본문의 '입주'가 창업으로 잡혔던 건)
    expect(mapBenefitTypes('진도 청년드림 만원주택 공급(공공임대주택) ○ 월 임대료 1만원 임대주택 공급, 입주자 모집')).not.toContain('startup');
    expect(mapBenefitTypes('강원형 공공임대주택 입주자 모집')).not.toContain('startup');
    expect(mapBenefitTypes('주거안정자금 융자(입주보증금 지원)')).toEqual(['loan', 'housing']);
    expect(mapBenefitTypes('청년 주거비 지원')).toEqual(['cash', 'housing']);
    expect(mapBenefitTypes('시간제보육 지원')).toEqual([]);
    expect(mapBenefitTypes('영유아보육료 지원')).toEqual(['voucher']);
  });
  it('주거 유형 분류 (다중 라벨, 엄격한 키워드)', () => {
    expect(mapBenefitTypes('청년 월세 지원')).toEqual(['cash', 'housing']);
    expect(mapBenefitTypes('전세자금 대출')).toEqual(['loan', 'housing']);
    expect(mapBenefitTypes('진도 청년드림 만원주택 공급(공공임대주택)')).toEqual(['housing']);
    expect(mapBenefitTypes('매입임대주택 입주자 모집')).toEqual(['housing']);
    expect(mapBenefitTypes('저소득층 집수리 지원')).toEqual(['housing']);
    expect(mapBenefitTypes('농기계 임대 사업')).not.toContain('housing');
    expect(mapBenefitTypes('소상공인 상가 임대료 지원금')).toEqual(['cash']);
    expect(mapBenefitTypes('창업보육센터 입주기업 모집')).toEqual(['startup']);
    const both = mapBenefitTypes('청년 창업가 임대주택 입주 지원');
    expect(both).toContain('housing');
    expect(both).toContain('startup');
    expect(both).toEqual(['housing', 'startup']); // BENEFIT_TYPES 순서
  });
  it('기업 맥락의 입주·창업은 창업·사업화로 분류', () => {
    expect(mapBenefitTypes('창업보육센터 입주기업 모집')).toContain('startup');
    expect(mapBenefitTypes('지식산업센터 입주 지원')).toContain('startup');
    expect(mapBenefitTypes('청년 창업가 임대주택 입주 지원')).toContain('startup');
    expect(mapBenefitTypes('예비창업 패키지 사업화 지원')).toContain('startup');
  });
  it('stripHtml 은 CR 을 남기지 않는다', () => {
    expect(stripHtml('○ 월 임대료 1만원\r\n○ 둘째 줄\r')).toBe('○ 월 임대료 1만원\n○ 둘째 줄');
  });
  it('splitLines', () => expect(splitLines('○ 신분증\n- 통장 사본\n\n')).toEqual(['신분증', '통장 사본']));
});

describe('dedup', () => {
  it('지역만 다른 공고(#15/#16)는 같은 groupKey', () => {
    const a = groupKey('강남구 아이맞이 출산축하금 지원', { regionDetail: '강남구' });
    const b = groupKey('해운대구 아이맞이 출산축하금 지원', { regionDetail: '해운대구' });
    expect(a).toBe(b);
    expect(a).toBe('아이맞이출산축하금지원');
  });
  it('다른 사업은 다른 key, 시·도명·연도는 제거', () => {
    expect(groupKey('청년 월세 지원')).not.toBe(groupKey('청년 교육 바우처'));
    expect(groupKey('서울특별시 2026년 청년 월세 지원')).toBe(groupKey('2027년 부산 청년 월세 지원'));
  });
  it('seriesKey 는 연도가 있을 때만, 연도가 달라도 같은 키', () => {
    expect(seriesKey('청년 월세 지원', 'gov24')).toBeNull();
    expect(seriesKey('2026년 창업 패키지', 'kstartup')).toBe(seriesKey('2027년 창업 패키지', 'kstartup'));
    expect(normalizeTitle('「A」·(b) 2026년 c')).toBe('abc');
  });
});

describe('parsePeriod — 신청 불필요(자동 적용) 계열', () => {
  it.each([
    '신청불필요',
    '신청 불필요',
    '신청불요',
    '별도의 신청절차가 없음',
    '개인 신청절차 없음',
    '별도의 신청절차가 필요없음',
    '별도 신청 불필요',
    '별도 신청 필요없음',
    '별도신청없이 대상자 선정시 지급',
    '해당 서비스는 신청없이 자격대상자에게 자동적으로 제공됩니다.',
    '장수어르신의 생일이 속한 달에 자동지급',
    '4월~11월(별도 신청 절차 없음)',
    '설, 추석(신청불요)',
  ])('%s → always + noApply, 원문 보존', (text) => {
    expect(parsePeriod(text)).toMatchObject({ kind: 'always', noApply: true, rawText: text });
  });

  it('신청이 필요 없다는 뜻이 아닌 표현은 건드리지 않는다', () => {
    for (const text of ['별도 신청기간 없음', '신청시기 없음', '해당없음', '2026년 신규모집 계획 없음', '별도 공지', '신청기간 없음']) {
      expect(parsePeriod(text).noApply).toBeUndefined();
    }
    expect(parsePeriod('별도 신청기간 없음').kind).toBe('unknown');
  });

  it('예산 소진 표현이 함께 있으면 budget 을 유지하되 noApply 를 표시', () => {
    expect(parsePeriod('별도의 신청절차가 없음(사업예산 범위 내 서비스 지원)')).toMatchObject({ kind: 'budget', noApply: true });
  });

  it('날짜가 있으면 fixed 를 유지하고 noApply 만 표시', () => {
    expect(parsePeriod('신청불필요 (2026.01.01 ~ 2026.12.31)')).toMatchObject({
      kind: 'fixed', startDate: '2026-01-01', endDate: '2026-12-31', noApply: true,
    });
  });

  it('noApply 가 아닌 기간에는 noApply 키가 없다 (기존 sourceHash 유지)', () => {
    expect('noApply' in parsePeriod('상시신청')).toBe(false);
    expect('noApply' in parsePeriod('2026.12.01 ~ 2026.12.20')).toBe(false);
  });
});
