// 순수 함수 (astro:content 비의존) — vitest/워커에서도 사용.
import type { Grant } from './schema';
import type { GrantIndexItem } from './filter';
import { extractBenefit, type BenefitParts } from './benefit-amount';
import { refineAudiences } from './audience';
import { todayKST } from './date';
import { isExplicitlyClosedText, isPastYearText } from './status';

/** 목록·추천에 노출할 공고 (active 만). */
export function isListed(g: Grant): boolean {
  return g.lifecycle === 'active';
}

/**
 * 요약문 금액·라벨·입주 비용 추출은 공고 1건당 한 번만 한다.
 * 목록·상세 페이지가 매번 "전체 공고 → toIndexItem"을 다시 돌리기 때문에,
 * 캐시가 없으면 빌드 비용이 페이지 수 × 공고 수로 늘어난다(11,334² ≈ 30분).
 * 빌드 1회 동안 공고 내용은 고정이므로 id 기준 캐시로 충분하다. 파생값 3종은 같은 항목에서 한 번에 계산한다.
 */
const amountHintCache = new Map<string, BenefitParts>();

const NO_BENEFIT: BenefitParts = { amount: null, label: null, cost: null };

function amountHintFor(g: Grant): BenefitParts {
  const cached = amountHintCache.get(g.id);
  if (cached !== undefined) return cached;
  const parts = extractBenefit({
    title: g.title,
    headline: g.benefit.headline,
    summary3: g.summary3,
    benefitTypes: g.benefitTypes,
  });
  // 원천 금액(amountText)이 있으면 카드는 그 금액을 쓰므로 보조 금액·라벨은 비운다 (입주 부담은 그대로 보여 준다).
  const result = g.benefit.amountText ? { ...NO_BENEFIT, cost: parts.cost } : parts;
  amountHintCache.set(g.id, result);
  return result;
}

export function toIndexItem(g: Grant): GrantIndexItem {
  const hint = amountHintFor(g);
  // 저장된 kind 가 옛 파싱 결과여도 기간 문구가 마감·지난 연도를 뜻하면 카드에서 마감으로 보이게 한다.
  // (빌드 시점의 KST 오늘로 판정 — 카드의 실시간 상태 갱신은 closed 플래그를 그대로 마감으로 본다.)
  const closedByText =
    g.period.kind !== 'fixed' && (isExplicitlyClosedText(g.period.rawText) || isPastYearText(g.period.rawText, todayKST()));
  return {
    id: g.id,
    title: g.title,
    agency: g.agency,
    // 제목에 근거 없는 자동 대상 태그는 빼고 (필터·정렬·개수까지 일관), 저장된 JSON 은 고치지 않는다.
    audiences: refineAudiences(g),
    regions: g.regions,
    regionDetail: g.regionDetail,
    benefitTypes: g.benefitTypes,
    headline: g.benefit.headline,
    amountText: g.benefit.amountText,
    amountHint: hint.amount,
    ...(hint.label ? { benefitLabel: hint.label } : {}),
    ...(hint.cost ? { costHint: hint.cost } : {}),
    period: {
      kind: g.period.kind,
      startDate: g.period.startDate,
      endDate: g.period.endDate,
      ...(g.period.noApply ? { noApply: true } : {}),
      ...(g.period.kind === 'closed' || closedByText ? { closed: true } : {}),
    },
    ...(g.period.noApply && g.period.rawText ? { periodNote: g.period.rawText.replace(/\s+/g, ' ').slice(0, 60) } : {}),
  };
}
