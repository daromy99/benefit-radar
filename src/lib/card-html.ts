// 서버(GrantCard.astro)와 클라이언트(목록 재렌더)가 공유하는 카드 마크업 (한 곳에서만 관리).
import type { GrantIndexItem } from './filter';
import { AUDIENCE_LABELS, BENEFIT_LABELS } from './labels';
import { getStatusView, type PeriodLike } from './status';
import { formatDotted } from './date';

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
    `<span class="status-badge ${extraClass}" data-status data-tone="${v.status}" data-kind="${period.kind}"` +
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

/** 혜택(지원 금액·유형) 셀. 금액 데이터가 없으면 유형 라벨, 그것도 없으면 원문 확인 안내. */
function benefitCellHtml(item: GrantIndexItem): string {
  const amount = item.amountText?.trim() ?? '';
  const types = item.benefitTypes.map((t) => BENEFIT_LABELS[t]);
  if (amount) {
    const sub = types.length ? `<span class="fact__sub">${escapeHtml(joinLabels(types))}</span>` : '';
    return `<span class="fact__v fact__v--amount">${escapeHtml(amount)}</span>${sub}`;
  }
  if (types.length) return `<span class="fact__v">${escapeHtml(joinLabels(types))}</span>`;
  return `<span class="fact__v fact__v--muted">공고 원문 확인</span>`;
}

/** 대상 셀. 원천에 대상 정보가 없는 공고는 '대상 확인 필요'로 정직하게 표시한다. */
function audienceCellHtml(item: GrantIndexItem): string {
  if (!item.audiences.length) return `<span class="fact__v fact__v--muted">대상 확인 필요</span>`;
  return `<span class="fact__v">${escapeHtml(joinLabels(item.audiences.map((a) => AUDIENCE_LABELS[a])))}</span>`;
}

export function renderCardHtml(item: GrantIndexItem, today: string): string {
  const regionText = item.regions.includes('전국')
    ? '전국'
    : [item.regions.join('·'), item.regionDetail].filter(Boolean).join(' ');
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
    `<h3 class="grant-card__title"><a href="/grants/${encodeURIComponent(item.id)}">${escapeHtml(item.title)}</a></h3>` +
    `<p class="grant-card__meta">${escapeHtml(item.agency)} · ${escapeHtml(regionText)}</p>` +
    `<div class="grant-card__facts">` +
    `<div class="fact fact--benefit"><span class="fact__k"><span class="fact__i" aria-hidden="true">💰</span>혜택</span>${benefitCellHtml(item)}</div>` +
    `<div class="fact fact--who"><span class="fact__k"><span class="fact__i" aria-hidden="true">👤</span>대상</span>${audienceCellHtml(item)}</div>` +
    `</div>` +
    `<p class="grant-card__headline">${escapeHtml(item.headline)}</p>${periodNote}` +
    `</article>`
  );
}
