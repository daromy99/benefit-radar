// 서버(GrantCard.astro)와 클라이언트(목록 재렌더)가 공유하는 카드 마크업 (한 곳에서만 관리).
import type { GrantIndexItem } from './filter';
import { AUDIENCE_LABELS, BENEFIT_LABELS } from './labels';
import { getStatusView, type PeriodLike } from './status';
import { formatDotted } from './date';
import { groupDisplayTitle, localityOf } from './group';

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

/** 카드에 쓰는 지역 표기 (전국 / 시·도 시·군·구). */
function regionText(item: GrantIndexItem): string {
  if (item.regions.includes('전국')) return '전국';
  return [item.regions.join('·'), item.regionDetail].filter(Boolean).join(' ');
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
  const types = item.benefitTypes.map((t) => BENEFIT_LABELS[t]);
  const typeText = types.length ? escapeHtml(joinLabels(types)) : '';

  if (amount) {
    const sub = types.length ? `<span class="fact__sub">${typeText}</span>` : '';
    return `<span class="fact__v fact__v--amount">${escapeHtml(amount)}</span>${sub}`;
  }
  if (derived) {
    const sub = `<span class="fact__sub">요약 기준${types.length ? ` · ${typeText}` : ''}</span>`;
    return `<span class="fact__v fact__v--amount">${escapeHtml(derived)}</span>${sub}`;
  }
  const sub = types.length ? `<span class="fact__sub">${typeText}</span>` : '';
  return `<span class="fact__v fact__v--unknown">금액은 공고에서 확인</span>${sub}`;
}

/** 대상 셀. 원천에 대상 정보가 없는 공고는 '대상 확인 필요'로 정직하게 표시한다. */
function audienceCellHtml(item: GrantIndexItem): string {
  if (!item.audiences.length) return `<span class="fact__v fact__v--muted">대상 확인 필요</span>`;
  return `<span class="fact__v">${escapeHtml(joinLabels(item.audiences.map((a) => AUDIENCE_LABELS[a])))}</span>`;
}

/** 접이식 목록에 한 번에 보여 줄 최대 지역 수 (나머지는 '외 N개 지역'으로 표시). */
const MAX_GROUP_ROWS = 12;

/**
 * 같은 사업이 지역만 다르게 올라온 경우의 '📍 N개 지역' 접이식 목록.
 * 카드 전체가 제목 링크로 덮여 있으므로(z-index) 여기서만 클릭을 되살린다 — CSS 주석 참고.
 */
function groupBlockHtml(group: GrantIndexItem[] | undefined, today: string): string {
  if (!group || group.length < 2) return '';
  const items = group
    .slice(0, MAX_GROUP_ROWS)
    .map((g) => {
      const view = getStatusView(g.period, today);
      // 지역만 다른 공고가 서로 구분되게: 상세 지역이 없으면 제목의 시·군·구 이름을 붙인다.
      const place = g.regionDetail || localityOf(g.title);
      const label = [regionText(g), place && !regionText(g).includes(place) ? place : ''].filter(Boolean).join(' ');
      return (
        `<li><a href="/grants/${encodeURIComponent(g.id)}">` +
        `<span class="grant-card__group-region">${escapeHtml(label)}</span>` +
        `<span class="grant-card__group-status">${escapeHtml(view.text)}</span></a></li>`
      );
    })
    .join('');
  const rest = group.length - MAX_GROUP_ROWS;
  const footer = rest > 0 ? `<li class="grant-card__group-more">외 ${rest}개 지역</li>` : '';
  return (
    `<details class="grant-card__group">` +
    `<summary><span aria-hidden="true">📍</span> ${group.length}개 지역</summary>` +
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
    `<p class="grant-card__meta">${escapeHtml(item.agency)} · ${escapeHtml(regionText(item))}</p>` +
    `<div class="grant-card__facts">` +
    `<div class="fact fact--benefit"><span class="fact__k"><span class="fact__i" aria-hidden="true">💰</span>혜택</span>${benefitCellHtml(item)}</div>` +
    `<div class="fact fact--who"><span class="fact__k"><span class="fact__i" aria-hidden="true">👤</span>대상</span>${audienceCellHtml(item)}</div>` +
    `</div>` +
    `<p class="grant-card__headline">${escapeHtml(item.headline)}</p>${periodNote}` +
    groupBlockHtml(group, today) +
    `</article>`
  );
}
