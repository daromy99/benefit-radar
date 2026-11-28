import { splitLines } from '../lib/normalize';
import type { AiInput, AiOutput, AiProvider } from './provider';

/**
 * 키 없이 파이프라인 전체를 검증하기 위한 결정론적 목 AI.
 * 오직 원문 텍스트에서만 문장을 만들며, 숫자를 새로 만들지 않는다(템플릿에 숫자 없음).
 */
export class MockAiProvider implements AiProvider {
  id = 'mock';

  async enrich(input: AiInput): Promise<AiOutput> {
    const { sections: s } = input;
    const eligibility = splitLines(s.target);
    const exclusions = splitLines(s.exclusions);
    const documents = splitLines(s.documents, 20);
    const howToApply = splitLines(s.howTo);

    const amount = input.amountText ? ` (${input.amountText})` : '';
    const summary3 = [
      `${input.agency}에서 운영하는 지원사업입니다.`,
      `지원 내용: ${input.headline}${amount}`,
      `신청 기간: ${input.periodText || '공식 공고에서 확인하세요'}`,
    ];

    const faq: AiOutput['faq'] = [
      {
        q: '신청 기간은 언제인가요?',
        a: `공고에 안내된 신청 기간은 "${input.periodText || '별도 안내'}"입니다. 일정은 바뀔 수 있으니 공식 공고에서 다시 확인하세요.`,
      },
    ];
    if (eligibility.length) faq.push({ q: '누가 신청할 수 있나요?', a: `${eligibility.join(' / ')}. 세부 요건은 공식 공고를 확인하세요.` });
    if (howToApply.length) faq.push({ q: '어떻게 신청하나요?', a: howToApply.join(' → ') });
    if (exclusions.length) faq.push({ q: '신청이 제한되는 경우가 있나요?', a: `${exclusions.join(' / ')} 등이 안내되어 있습니다.` });
    if (documents.length) faq.push({ q: '어떤 서류가 필요한가요?', a: `${documents.join(', ')} 등이 안내되어 있습니다. 필요 서류는 공고별로 달라질 수 있습니다.` });

    return { summary3, eligibility, exclusions, documents, howToApply, faq: faq.slice(0, 5) };
  }
}
