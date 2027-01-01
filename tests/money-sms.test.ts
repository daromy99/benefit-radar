import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeSms, dateChoices, maskPersonal, sampleSms, sureDate } from '../src/lib/money/sms';

const TODAY = '2027-01-01';
const dates = (t: string) => analyzeSms(t, TODAY).dates.map((d) => d.ymd);
const amounts = (t: string) => analyzeSms(t, TODAY).amounts.map((a) => a.value);

describe('개인정보 가리기', () => {
  it.each([
    ['010-1234-5678', '010-****-****'],
    ['01012345678', '010-****-****'],
    ['010 1234 5678', '010-****-****'],
    ['010–1234–5678', '010-****-****'],
    ['０１０－１２３４－５６７８', '010-****-****'],
    ['+82 10-1234-5678', '+82 10-****-****'],
    ['02-123-4567', '02-****-****'],
    ['(031)123-4567', '(031-****-****'],
    ['070-1234-5678', '070-****-****'],
    ['900101-1234567', '******-*******'],
    ['9001011234567', '********'],
    ['1234-5678-9012-3456', '****-****-****-****'],
  ])('%s', (raw, masked) => {
    expect(maskPersonal(`문의 ${raw} 입니다`)).toBe(`문의 ${masked} 입니다`);
  });
  it.each([
    '계약번호: 12345678',
    '가입번호 AB-123456',
    '고객번호는 123456',
    '계좌번호 110 123 456789.',
    '계좌 신한 110-123-456789, 국민은행',
    '계약번호 12345678만료 예정',
    '회원 ID hong1234',
    '주민등록번호 900101-1234567',
  ])('이름표가 붙은 번호: %s', (raw) => {
    expect(maskPersonal(raw)).not.toMatch(/\d{2}/);
  });
  it('대표번호·날짜·금액은 그대로 둔다', () => {
    const text = '고객센터 1588-0000, 2026-03-20-2027-03-19, 2027.03.20 월 39,600원, 계약 만료일 2027-03-20';
    expect(maskPersonal(text)).toBe(text);
  });
  it('번호 바로 뒤의 날짜와 금액을 먹지 않는다', () => {
    expect(maskPersonal('계약번호 12345678 2027.03.20 만료')).toContain('2027.03.20');
    expect(maskPersonal('계약번호 12345678 12월 20일 만료')).toContain('12월 20일');
    expect(amounts('계약번호 12345678 17,600원')).toEqual([17_600]);
  });
  it('이미 가린 글자를 다시 가려도 같다', () => {
    const once = maskPersonal(sampleSms(TODAY));
    expect(maskPersonal(once)).toBe(once);
  });
  it('후보 설명과 이름에도 원래 번호가 남지 않는다', () => {
    const out = JSON.stringify(analyzeSms('[010-1234-5678] 가입번호 8012345678 2027.03.20 종료 010-1234-5678 월 39,600원', TODAY));
    for (const secret of ['1234-5678', '8012345678']) expect(out).not.toContain(secret);
  });
});

describe('날짜 후보', () => {
  it.each([
    '2027.03.20 종료',
    '2027-03-20 종료',
    '2027/3/20 종료',
    '2027. 3. 20. 종료',
    '2027년 3월 20일 종료',
    '20270320 종료',
  ])('%s', (text) => {
    expect(analyzeSms(text, TODAY).dates).toMatchObject([{ ymd: '2027-03-20', yearGuessed: false, role: 'end' }]);
  });
  it('연도가 없으면 다가오는 날로 추정하되 추정임을 표시한다', () => {
    expect(analyzeSms('3월 20일까지', TODAY).dates).toMatchObject([{ ymd: '2027-03-20', yearGuessed: true, role: 'end' }]);
    expect(analyzeSms("'27.03.20 만료", TODAY).dates).toMatchObject([{ ymd: '2027-03-20', yearGuessed: true }]);
    expect(dates('3/20 결제')).toEqual(['2027-03-20']);
  });
  it('연도 없는 날짜가 최근에 지났으면 작년과 올해를 모두 후보로 낸다', () => {
    expect(dates('12월 31일 종료')).toEqual(['2027-12-31', '2026-12-31']);
  });
  it('없는 날짜는 버리고, 그 일부를 다른 날짜로 다시 읽지 않는다', () => {
    expect(dates('2027.02.30 종료')).toEqual([]);
    expect(dates('2026년 2월 29일 종료')).toEqual([]);
    expect(dates('13월 1일, 99/99')).toEqual([]);
  });
  it('기간은 두 날짜를 모두 후보로 낸다', () => {
    const { dates: d } = analyzeSms('이용기간 2026.03.20~2027.03.19', TODAY);
    expect(d.map((x) => [x.ymd, x.role])).toEqual([['2026-03-20', null], ['2027-03-19', 'end']]);
  });
});

describe('후보 설명', () => {
  it('옆에 있는 날짜와 금액을 중간에서 자르지 않는다', () => {
    const r = analyzeSms(sampleSms(TODAY), TODAY);
    expect(r.dates[1]!.context).toBe('…종료되어 2027.01.22부터 월 17,600원에서…');
    expect(r.amounts[0]!.context).toContain('17,600원에서');
    for (const c of [...r.dates, ...r.amounts]) expect(c.context).not.toMatch(/^….?[\d.,]/);
  });
});

describe('금액 후보', () => {
  it('원 단위 표기를 읽는다', () => {
    expect(amounts('17,600원 / 월 39,600원')).toEqual([17_600, 39_600]);
    expect(amounts('17600 원, ₩13,500, 3만9천원, 2만 5,300원, 5만원, 0원')).toEqual([17_600, 13_500, 39_000, 25_300, 50_000, 0]);
  });
  it('월 요금인지 구분한다 (‘3월 17,600원’ 의 월은 달 이름이다)', () => {
    const monthly = (t: string) => analyzeSms(t, TODAY).amounts[0]!.monthly;
    expect(monthly('월 39,600원')).toBe(true);
    expect(monthly('매월 39,600원')).toBe(true);
    expect(monthly('39,600원/월')).toBe(true);
    expect(monthly('3월 17,600원')).toBe(false);
  });
  it('원이 없거나 표기가 깨진 숫자는 금액으로 보지 않는다', () => {
    expect(amounts('데이터 7GB, 1588-0000, 1,76원, 1.5만원, 999999999999원')).toEqual([]);
  });
});

describe('유형', () => {
  it.each([
    ['알뜰폰 할인 종료 안내', 'mobile'],
    ['인터넷 약정 만료 안내', 'internet'],
    ['OTT 무료체험이 곧 끝납니다', 'ott'],
    ['정수기 렌탈 계약 안내', 'rental'],
  ])('%s → %s', (text, kind) => {
    expect(analyzeSms(text, TODAY)).toMatchObject({ kinds: [kind], sureKind: kind });
  });
  it('‘약정’ 만 있거나 두 종류가 섞이면 확정하지 않는다', () => {
    expect(analyzeSms('약정이 만료됩니다', TODAY)).toMatchObject({ kinds: ['mobile', 'internet'], sureKind: null, keywords: ['약정'] });
    expect(analyzeSms('인터넷+알뜰폰 결합', TODAY)).toMatchObject({ kinds: ['mobile', 'internet'], sureKind: null });
  });
  it('단서가 없으면 빈 결과다', () => {
    expect(analyzeSms('안녕하세요', TODAY)).toEqual({ masked: '안녕하세요', dates: [], amounts: [], kinds: [], sureKind: null, keywords: [], name: '' });
  });
});

describe('모호하면 확정하지 않는다', () => {
  const choose = (text: string, kind: Parameters<typeof sureDate>[1]) => sureDate(analyzeSms(text, TODAY).dates, kind);
  it('연도·뜻이 분명한 날짜가 하나뿐일 때만 미리 고른다', () => {
    expect(choose('약정 만료일: 2027.03.20', 'internet')).toBe('2027-03-20');
    expect(choose('2027.03.20 첫 결제', 'ott')).toBe('2027-03-20');
  });
  it('날짜가 둘, 연도 추정, 뜻을 모름, 종류를 모름이면 고르지 않는다', () => {
    expect(choose('2026.03.20~2027.03.19', 'internet')).toBeNull();
    expect(choose('3월 20일 만료', 'internet')).toBeNull();
    expect(choose('2027.03.20 안내드립니다', 'internet')).toBeNull();
    expect(choose('2027.03.20 만료', null)).toBeNull();
  });
  it('알뜰폰·OTT 의 ‘종료일’ 은 다음 날과 함께 보여 주고 고르게 한다', () => {
    const { dates: d } = analyzeSms('할인이 2027.02.28 종료됩니다', TODAY);
    expect(dateChoices(d, 'mobile').map((c) => c.ymd)).toEqual(['2027-02-28', '2027-03-01']);
    expect(dateChoices(d, 'internet').map((c) => c.ymd)).toEqual(['2027-02-28']);
    expect(sureDate(d, 'mobile')).toBeNull();
  });
});

describe('샘플 문자', () => {
  it('유형·날짜 2개·금액 2개를 찾고 번호는 가린다', () => {
    const r = analyzeSms(sampleSms(TODAY), TODAY);
    expect(r).toMatchObject({ sureKind: 'mobile', name: '예시모바일' });
    expect(r.dates.map((d) => [d.ymd, d.role])).toEqual([['2027-01-21', 'end'], ['2027-01-22', 'start']]);
    expect(r.amounts).toMatchObject([{ value: 17_600, monthly: true }, { value: 39_600, monthly: true }]);
    expect(r.masked).toContain('010-****-****');
    expect(r.masked).not.toMatch(/8012345678|1234-5678/);
  });
});

describe('XSS', () => {
  it('태그가 든 문자에서도 값만 찾고, 태그를 서비스명으로 쓰지 않는다', () => {
    const r = analyzeSms('[<img src=x onerror=alert(1)>] <script>alert(1)</script> 인터넷 2027.03.20 만료 월 39,600원', TODAY);
    expect(r.name).toBe('');
    expect(r.dates[0]!.ymd).toBe('2027-03-20');
    expect(r.amounts[0]!.value).toBe(39_600);
  });
  it('화면 코드는 문자열을 HTML 로 해석하는 API 를 쓰지 않는다', () => {
    for (const dir of ['src/scripts', 'src/lib/money']) {
      for (const file of readdirSync(dir)) {
        expect(readFileSync(`${dir}/${file}`, 'utf8'), file).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|createContextualFragment|\beval\(/);
      }
    }
  });
  it('입력을 다루는 코드에 네트워크 요청이 없다', () => {
    for (const dir of ['src/scripts', 'src/lib/money']) {
      for (const file of readdirSync(dir)) {
        expect(readFileSync(`${dir}/${file}`, 'utf8'), file).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/);
      }
    }
  });
});
