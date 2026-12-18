import { describe, expect, it } from 'vitest';
import { displayBenefitHeadline, isBrokenBenefitHeadline } from '../src/lib/benefit-headline';

describe('isBrokenBenefitHeadline', () => {
  it('20자 미만이거나 비어 있으면 깨진 값', () => {
    expect(isBrokenBenefitHeadline('2026년')).toBe(true);
    expect(isBrokenBenefitHeadline('○ 보훈예우수당')).toBe(true);
    expect(isBrokenBenefitHeadline('')).toBe(true);
    expect(isBrokenBenefitHeadline(null)).toBe(true);
  });

  it('원문 소제목·기호만 있으면 길이와 무관하게 깨진 값', () => {
    expect(isBrokenBenefitHeadline('○ 지원내용')).toBe(true);
    expect(isBrokenBenefitHeadline('❍ 지원기준(대상)')).toBe(true);
    expect(isBrokenBenefitHeadline('>')).toBe(true);
    expect(isBrokenBenefitHeadline('○ 지원대상 : ')).toBe(true);
    expect(isBrokenBenefitHeadline('○ 지원기준(아래의 요건을 모두 충족한 자) ')).toBe(true);
    expect(isBrokenBenefitHeadline('❍ 서비스 내용 ')).toBe(true);
  });

  it('20자 이상의 실제 내용이 있으면 정상 값', () => {
    expect(isBrokenBenefitHeadline('산모·신생아 건강관리 서비스 비용 40% ~ 70% 지원')).toBe(false);
    expect(isBrokenBenefitHeadline('○ 출산가정에 건강관리사를 파견하고 서비스 비용의 일부를 지원합니다')).toBe(false);
    expect(isBrokenBenefitHeadline('○ 지원대상 : 화성시에서 난임시술 지원결정을 받고 시술비를 지원받은 경우')).toBe(false);
  });
});

describe('displayBenefitHeadline', () => {
  it('정상 headline 은 앞뒤 공백만 정리해 그대로 쓴다', () => {
    const headline = '  산모·신생아 건강관리 서비스 비용을 40% ~ 70%까지 지원합니다  ';
    expect(displayBenefitHeadline({ benefit: { headline }, summary3: ['요약 첫 문장'] })).toBe(
      '산모·신생아 건강관리 서비스 비용을 40% ~ 70%까지 지원합니다',
    );
  });

  it('깨진 headline 은 summary3 첫 문장으로 대체한다', () => {
    expect(
      displayBenefitHeadline({
        benefit: { headline: '○ 지원내용' },
        summary3: ['보건복지부의 치매 치료관리비 지원사업은 보건소에 치매환자로 등록된 자를 대상으로 합니다.', '둘째', '셋째'],
      }),
    ).toBe('보건복지부의 치매 치료관리비 지원사업은 보건소에 치매환자로 등록된 자를 대상으로 합니다.');
  });

  it('summary3 첫 문장이 비면 다음 문장을, 모두 없으면 빈 문자열을 돌려준다', () => {
    expect(displayBenefitHeadline({ benefit: { headline: '>' }, summary3: ['', '둘째 문장', '셋째'] })).toBe('둘째 문장');
    expect(displayBenefitHeadline({ benefit: { headline: '>' }, summary3: [] })).toBe('');
  });
});
