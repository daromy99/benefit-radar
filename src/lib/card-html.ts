// 서버(GrantCard.astro)와 클라이언트(목록 재렌더)가 공유하는 카드 마크업 (한 곳에서만 관리).
import type { GrantIndexItem } from './filter';
import { AUDIENCE_LABELS, BENEFIT_LABELS } from './labels';
import { getStatusView } from './status';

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
    ` data-start="${period.startDate ?? ''}" data-end="${period.endDate ?? ''}">${escapeHtml(v.text)}</span>`
  );
}

export function renderCardHtml(item: GrantIndexItem, today: string): string {
  const regionText = item.regions.includes('전국')
    ? '전국'
    : [item.regions.join('·'), item.regionDetail].filter(Boolean).join(' ');
  const tags = [
    ...item.audiences.map((a) => AUDIENCE_LABELS[a]),
    ...item.benefitTypes.map((t) => BENEFIT_LABELS[t]),
  ]
    .map((t) => `<li class="tag">${escapeHtml(t)}</li>`)
    .join('');
  const amount = item.amountText
    ? `<p class="grant-card__amount">${escapeHtml(item.amountText)}</p>`
    : '';
  return (
    `<article class="grant-card" data-grant-id="${escapeHtml(item.id)}">` +
    `<div class="grant-card__top">${statusBadgeHtml(item.period, today)}` +
    `<button type="button" class="fav-btn" data-fav-id="${escapeHtml(item.id)}" aria-pressed="false" aria-label="관심 공고 저장: ${escapeHtml(item.title)}">` +
    `<span class="fav-icon" aria-hidden="true">☆</span></button></div>` +
    `<h3 class="grant-card__title"><a href="/grants/${encodeURIComponent(item.id)}">${escapeHtml(item.title)}</a></h3>` +
    `<p class="grant-card__meta">${escapeHtml(item.agency)} · ${escapeHtml(regionText)}</p>` +
    `<p class="grant-card__headline">${escapeHtml(item.headline)}</p>${amount}` +
    `<ul class="grant-card__tags" aria-label="대상 및 유형">${tags}</ul>` +
    `</article>`
  );
}
