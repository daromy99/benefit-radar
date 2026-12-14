// 카드·상세·JSON-LD 의 대상 표기 정리 (순수 함수, 빌드타임·네트워크 없음).
// 수집기(AUDIENCE_RULES)는 대상 텍스트·해시태그·제목을 한 덩어리로 검사해 본문 키워드로 오탐이 생긴다.
// 제목에서 읽히는 대상을 우선하고, 제목에 근거 없는 자동 태그는 표시에서 뺀다. 저장된 JSON 은 고치지 않는다.
import type { Audience } from './schema';
import { AUDIENCE_LABELS } from './labels';

/** 제목 키워드 → 대상. 표기 순서도 이 순서를 따른다. */
const TITLE_RULES: Array<[RegExp, Audience]> = [
  [/청년|청소년/, 'youth'],
  [/신입생|육아|학부모|임산부|자녀/, 'parent'],
  [/소상공인|자영업|사업자|중소기업/, 'business'],
  [/직장인|근로자|재직/, 'worker'],
  [/예비\s?창업/, 'founder'],
  [/어르신|노인|고령/, 'senior'],
];

export const AUDIENCE_UNKNOWN_LABEL = '대상 공고 확인';

/** 제목에서 뽑은 대상 (없으면 []). */
export function titleAudiences(title: string): Audience[] {
  const t = title.normalize('NFC');
  const out: Audience[] = [];
  for (const [re, a] of TITLE_RULES) if (re.test(t) && !out.includes(a)) out.push(a);
  return out;
}

/** 제목 우선 → 저장된 audiences → []. */
export function refineAudiences(g: { title: string; audiences: Audience[] }): Audience[] {
  const fromTitle = titleAudiences(g.title);
  return fromTitle.length > 0 ? fromTitle : g.audiences;
}

/** 카드·상세에 보일 대상 라벨들. 대상이 없으면 []. */
export function displayAudiences(item: { title: string; audiences: Audience[] }): string[] {
  const newcomer = /신입생/.test(item.title);
  return refineAudiences(item).map((a) => (a === 'parent' && newcomer ? '육아·학부모(신입생)' : AUDIENCE_LABELS[a]));
}
