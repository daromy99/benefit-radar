// 엣지케이스 #5: AI 출력의 숫자가 원문에 없으면 환각으로 간주.
import type { AiOutput } from '../../src/lib/schema';

const canon = (s: string): string => String(Number(s.replaceAll(',', '')));

/** 숫자 토큰을 정규형(콤마·앞자리 0 제거)으로 추출. 소수는 한 토큰("1.5")으로 본다. */
export function extractNumbers(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const n = Number(m[0].replaceAll(',', ''));
    if (!Number.isNaN(n)) out.push(String(n));
  }
  return out;
}

/** 소수점·날짜 구분점을 무시한 정수 덩어리들 ("2026.03.01" → 2026, 3, 1). */
function digitRuns(text: string): string[] {
  return [...text.matchAll(/\d[\d,]*/g)].map((m) => canon(m[0].replace(/,$/, ''))).filter((s) => s !== 'NaN');
}

export function flattenOutput(o: AiOutput): string {
  return [
    ...o.summary3,
    ...o.eligibility,
    ...o.exclusions,
    ...o.documents,
    ...o.howToApply,
    ...o.faq.flatMap((f) => [f.q, f.a]),
  ].join('\n');
}

export interface GroundingResult {
  grounded: boolean;
  ungrounded: string[];
}

/** 출력 숫자는 (a) 원문에 같은 값이 있거나 (b) 점으로 이어진 각 조각이 모두 원문에 있어야 한다. */
export function checkGrounding(output: AiOutput, sourceText: string): GroundingResult {
  const allowed = new Set([...extractNumbers(sourceText), ...digitRuns(sourceText)]);
  const ok = (token: string) => allowed.has(token) || token.split('.').every((p) => allowed.has(canon(p)));
  const bad = [...new Set(extractNumbers(flattenOutput(output)).filter((n) => !ok(n)))];
  return { grounded: bad.length === 0, ungrounded: bad };
}
