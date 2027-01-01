// 서버(GrantCard.astro)와 클라이언트(목록 재렌더)가 공유하는 카드 마크업 (한 곳에서만 관리).
import type { GrantIndexItem } from './filter';
import { BENEFIT_LABELS } from './labels';
import { getStatusView, type PeriodLike } from './status';
import { formatDotted } from './date';
import { groupDisplayTitle, groupMetaLine, groupRegionSummary, groupToggleLabel, localityOf, metaLine, orderGroupItems, shortRegionLabel } from './group';
import { AUDIENCE_UNKNOWN_LABEL, displayAudiences } from './audience';

export function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function statusBadgeHtml(period: GrantIndexItem['period'], today: string, extraClass = ''): string {
  const v = getStatusView(period, today);
  return (
    `<span class="status-badge ${extraClass}" data-status data-tone="${v.status}" data-kind="${period.kind}"${period.closed ? ' data-closed="1"' : ''}` +
    ` data-start="${period.startDate ?? ''}" data-end="${period.endDate ?? ''}"${period.noApply ? ' data-noapply="1"' : ''}>${escapeHtml(v.text)}</span>`
  );
}

/** 라벨 여러 개를 '·' 로 잇고, 카드 폭을 넘지 않게 '외 N' 으로 줄인다. */
function joinLabels(labels: string[], max = 2): string {
  if (!labels.length) return '';
  if (labels.length <= max) return labels.join('·');
  return `${labels.slice(0, max).join('·')} 외 ${labels.length - max}`;
}

/**
 * 배지 옆에 붙는 마감일 (예: 12.20 마감).
 * 날짜가 있는 고정 기간 공고에서만, 접수예정·오늘마감(배지가 이미 말함)·마감됨은 생략한다.
 * 정보가 없으면 아무것도 만들지 않는다(억지 표기 금지).
 */
function deadlineDateText(period: PeriodLike, today: string): string {
  if (period.kind !== 'fixed' || !period.endDate) return '';
  const v = getStatusView(period, today);
  if (v.status === 'upcoming' || v.status === 'closed' || v.dDay === 'D-Day') return '';
  return `${formatDotted(period.endDate).slice(5)} 마감`;
}

/** 목록에서 기업·법인 전용 구간이 시작될 때 한 번 넣는 구분 헤더 문구. */
export const SEGMENT_HEADER_TEXT = '🏢 여기부터 기업·법인 공고';

/**
 * 구분 헤더가 필요한지. prevTier 는 바로 앞 카드의 audienceTier (첫 카드면 null).
 * 기업·법인 전용(2) 카드가 개인·미분류(0·1) 카드 뒤, 또는 목록 맨 앞에 처음 나올 때만 true — 연속된 기업 카드에는 한 번만.
 */
export function needsSegmentHeader(prevTier: number | null, tier: number): boolean {
  return tier === 2 && prevTier !== 2;
}

export function segmentHeaderHtml(): string {
  return `<div class="grant-list__segment" role="separator" data-segment-header>${escapeHtml(SEGMENT_HEADER_TEXT)}</div>`;
}

/**
 * 혜택(지원 금액·유형) 셀.
 * 1) 원천에 금액이 있으면 금액을 앞세운다.
 * 2) 없으면 요약문에서 보조 추출한 금액(있을 때만)을 '요약 기준'으로 밝혀 보여준다.
 * 3) 둘 다 없으면 유형 라벨 아래에 '금액은 공고에서 확인'을 분명히 적는다.
 */
function benefitCellHtml(item: GrantIndexItem): string {
  const amount = item.amountText?.trim() ?? '';
  const derived = amount ? '' : (item.amountHint?.trim() ?? '');
  const label = amount || derived ? '' : (item.benefitLabel?.trim() ?? '');
  const types = item.benefitTypes.map((t) => BENEFIT_LABELS[t]);
  const typeText = types.length ? escapeHtml(joinLabels(types)) : '';
  // 혜택에서 뺀 보증금·임대료 등은 버리지 않고 작은 줄로 보여 준다 (입주 비용 맥락이 없으면 줄을 만들지 않는다).
  const cost = item.costHint?.trim() ? `<span class="fact__sub">입주 부담: ${escapeHtml(item.costHint.trim())}</span>` : '';

  if (amount) {
    const sub = types.length ? `<span class="fact__sub">${typeText}</span>` : '';
    return `<span class="fact__v fact__v--amount">${escapeHtml(amount)}</span>${sub}${cost}`;
  }
  if (derived) {
    const sub = `<span class="fact__sub">요약 기준${types.length ? ` · ${typeText}` : ''}</span>`;
    return `<span class="fact__v fact__v--amount">${escapeHtml(derived)}</span>${sub}${cost}`;
  }
  const sub = types.length ? `<span class="fact__sub">${typeText}</span>` : '';
  if (label) return `<span class="fact__v fact__v--label">${escapeHtml(label)}</span>${sub}${cost}`;
  return `<span class="fact__v fact__v--unknown">금액은 공고에서 확인</span>${sub}${cost}`;
}

/** 대상 셀. 제목 우선으로 정리한 대상을 보여 주고, 정보가 없으면 '자격 조건 확인 필요'을 작게 표시한다. */
function audienceCellHtml(item: GrantIndexItem): string {
  const labels = displayAudiences(item);
  if (!labels.length) return `<span class="fact__v fact__v--muted">${AUDIENCE_UNKNOWN_LABEL}</span>`;
  return `<span class="fact__v">${escapeHtml(joinLabels(labels))}</span>`;
}

/** 접이식 목록에 한 번에 보여 줄 최대 지역 수 (나머지는 '외 N개 지역'으로 표시). */
const MAX_GROUP_ROWS = 12;

/**
 * 같은 사업이 지역만 다르게 올라온 경우의 '📍 N개 지역' 접이식 목록.
 * 카드 전체가 제목 링크로 덮여 있으므로(z-index) 여기서만 클릭을 되살린다 — CSS 주석 참고.
 */
function groupBlockHtml(group: GrantIndexItem[] | undefined, today: string): string {
  if (!group || group.length < 2) return '';
  const ordered = orderGroupItems(group, today);
  const items = ordered
    .slice(0, MAX_GROUP_ROWS)
    .map(({ item: g, kind }) => {
      const view = getStatusView(g.period, today);
      // 지역만 다른 공고가 서로 구분되게: 시·군·구가 없으면 제목의 시·군·구 이름을 붙인다.
      const short = shortRegionLabel(g);
      const place = localityOf(g.title);
      const label =
        kind === 'national'
          ? '전국 (별도 확인)'
          : [short, place && !short.includes(place) ? place : ''].filter(Boolean).join(' ');
      return (
        `<li${kind === 'closed' ? ' class="grant-card__group-item--closed"' : ''}><a href="/grants/${encodeURIComponent(g.id)}">` +
        `<span class="grant-card__group-region">${escapeHtml(label)}</span>` +
        `<span class="grant-card__group-status">${escapeHtml(view.text)}</span></a></li>`
      );
    })
    .join('');
  const rest = ordered.length - MAX_GROUP_ROWS;
  const footer = rest > 0 ? `<li class="grant-card__group-more">외 ${rest}개 지역</li>` : '';
  return (
    `<details class="grant-card__group">` +
    `<summary><span aria-hidden="true">📍</span> ${escapeHtml(groupToggleLabel(groupRegionSummary(group, today)))}</summary>` +
    `<ul>${items}${footer}</ul></details>`
  );
}

export function renderCardHtml(item: GrantIndexItem, today: string, group?: GrantIndexItem[]): string {
  const deadlineDate = deadlineDateText(item.period, today);
  const deadline =
    deadlineDate !== '' ? `<span class="grant-card__enddate">${escapeHtml(deadlineDate)}</span>` : '';
  // 신청 버튼이 없는 이유를 원문 그대로 보여준다 (예: 공고 원문 기한: “신청불필요”)
  const periodNote =
    item.period.noApply && item.periodNote
      ? `<p class="grant-card__period-note">공고 원문 기한: “${escapeHtml(item.periodNote)}”</p>`
      : '';
  return (
    `<article class="grant-card" data-grant-id="${escapeHtml(item.id)}">` +
    `<div class="grant-card__top">${statusBadgeHtml(item.period, today)}${deadline}` +
    `<button type="button" class="fav-btn" data-fav-id="${escapeHtml(item.id)}" aria-pressed="false" aria-label="관심 공고 저장: ${escapeHtml(item.title)}">` +
    `<span class="fav-icon" aria-hidden="true">☆</span></button></div>` +
    `<h3 class="grant-card__title"><a href="/grants/${encodeURIComponent(item.id)}">${escapeHtml(group && group.length > 1 ? groupDisplayTitle(item.title, item.regionDetail) : item.title)}</a></h3>` +
    `<p class="grant-card__meta">${escapeHtml(
      group && group.length > 1 ? groupMetaLine(item, group, today) : metaLine(item),
    )}</p>` +
    `<div class="grant-card__facts">` +
    `<div class="fact fact--benefit"><span class="fact__k"><span class="fact__i" aria-hidden="true">💰</span>혜택</span>${benefitCellHtml(item)}</div>` +
    `<div class="fact fact--who"><span class="fact__k"><span class="fact__i" aria-hidden="true">👤</span>대상</span>${audienceCellHtml(item)}</div>` +
    `</div>` +
    `<p class="grant-card__headline">${escapeHtml(item.headline)}</p>${periodNote}` +
    groupBlockHtml(group, today) +
    `</article>`
  );
}
