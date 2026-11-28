import { AiOutputSchema, type AiOutput } from '../../src/lib/schema';
import type { GrantDraft } from '../sources/types';

export { AiOutputSchema };
export type { AiOutput };

/** AI 에 넘기는 입력. 금액·날짜·URL 은 원천 필드에서만 오며 AI 가 만들지 않는다. */
export interface AiInput {
  title: string;
  agency: string;
  periodText: string;
  headline: string;
  amountText: string | null;
  sections: GrantDraft['sections'];
}

export interface AiProvider {
  id: string;
  /** 원문에 근거한 서술만 생성. 숫자·조건을 새로 만들면 grounding 검사에서 걸러진다. */
  enrich(input: AiInput): Promise<unknown>;
}

export function toAiInput(d: GrantDraft): AiInput {
  return {
    title: d.title,
    agency: d.agency,
    periodText: d.period.rawText,
    headline: d.benefit.headline,
    amountText: d.benefit.amountText,
    sections: d.sections,
  };
}

/** grounding 기준이 되는 원문 전체 (AI 가 볼 수 있는 모든 텍스트). */
export function buildSourceText(input: AiInput): string {
  return [
    input.title,
    input.agency,
    input.periodText,
    input.headline,
    input.amountText ?? '',
    ...Object.values(input.sections),
  ].join('\n');
}
