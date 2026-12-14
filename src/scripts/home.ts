// 홈 필터·검색·URL 동기화. 첫 24건은 SSR 로 이미 들어 있고, 나머지는 경량 인덱스를 지연 로딩한다.
import { needsSegmentHeader, renderCardHtml, segmentHeaderHtml } from '../lib/card-html';
import { todayKST } from '../lib/date';
import {
  EMPTY_FILTER,
  audienceTier,
  filterGrants,
  isEmptyFilter,
  parseQuery,
  serializeQuery,
  sortGrants,
  toggleChip,
  type FilterGroup,
  type FilterState,
  type GrantIndexItem,
} from '../lib/filter';
import { groupRows, listCountLabel, moreLabel, shouldGroup, type GrantRow } from '../lib/group';

const PAGE = 24;
const AD_EVERY = 8;
const AD_MAX = 3;

/**
 * 개인 우선 정렬은 '전체' 기본 목록에서만 의미가 있다.
 * 대상을 직접 고르셨거나 검색어가 있으면 입력한 의도를 그대로 따른다.
 */
function sortOptions(state: FilterState) {
  return { personalFirst: state.audiences.length === 0 && !state.q.trim() };
}

function init() {
  const root = document.querySelector<HTMLElement>('[data-home]');
  if (!root) return;
  const list = root.querySelector<HTMLElement>('[data-grant-list]')!;
  const countEl = root.querySelector<HTMLElement>('[data-result-count]')!;
  const emptyEl = root.querySelector<HTMLElement>('[data-empty]')!;
  const moreBtn = root.querySelector<HTMLButtonElement>('[data-more]')!;
  const resetBtns = root.querySelectorAll<HTMLButtonElement>('[data-reset]');
  const input = root.querySelector<HTMLInputElement>('[data-search]')!;
  const chips = root.querySelectorAll<HTMLButtonElement>('[data-chip]');
  const adTpl = root.querySelector<HTMLTemplateElement>('#ad-tpl');
  const total = Number(root.dataset.total ?? 0);

  let state: FilterState = parseQuery(location.search);
  let index: GrantIndexItem[] | null = null;
  let loading: Promise<GrantIndexItem[]> | null = null;
  let filtered: GrantRow[] = [];
  let shown = list.querySelectorAll('.grant-card').length;
  let stale = false; // SSR 목록이 아닌 클라이언트 목록으로 교체했는가

  function loadIndex(): Promise<GrantIndexItem[]> {
    if (index) return Promise.resolve(index);
    loading ??= fetch('/grants-index.json')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<GrantIndexItem[]>;
      })
      .then((j) => (index = j));
    return loading;
  }

  /** 인덱스 중 '지원사업' 수 (묶인 카드 뒤에 숨은 공고 포함). */
  function grantCount(rows: GrantRow[]): number {
    return rows.reduce((n, r) => n + r.group.length, 0);
  }

  function syncUI() {
    chips.forEach((chip) => {
      const group = chip.dataset.group as FilterGroup;
      const value = chip.dataset.value ?? '';
      const pressed = value === '전체' ? state.audiences.length === 0 : state[group].includes(value);
      chip.setAttribute('aria-pressed', String(pressed));
    });
    if (input.value !== state.q) input.value = state.q;
    resetBtns.forEach((b) => (b.hidden = isEmptyFilter(state)));
    document.dispatchEvent(new CustomEvent('br:filter', { detail: state })); // 마감 알림 배너가 조건을 따라간다
  }

  /** 필터 결과를 카드 줄로 만든다. 홈 기본 목록에서만 지역만 다른 같은 사업을 한 장으로 묶는다. */
  function buildRows(items: GrantIndexItem[]): GrantRow[] {
    const today = todayKST();
    const sorted = sortGrants(filterGrants(items, state, today), today, sortOptions(state));
    return shouldGroup(state) ? groupRows(sorted) : sorted.map((it) => ({ item: it, group: [it] }));
  }

  function renderList() {
    const today = todayKST();
    const parts: string[] = [];
    let ads = 0;
    // 기본 정렬(개인 우선)일 때만 기업·법인 구간 헤더를 넣는다. 정렬은 그대로, 표시만 추가.
    const segmented = sortOptions(state).personalFirst;
    filtered.slice(0, shown).forEach((row, i) => {
      if (segmented && needsSegmentHeader(i > 0 ? audienceTier(filtered[i - 1].item) : null, audienceTier(row.item))) {
        parts.push(segmentHeaderHtml());
      }
      const alone = row.group.length < 2;
      parts.push(renderCardHtml(row.item, today, alone ? undefined : row.group));
      if ((i + 1) % AD_EVERY === 0 && ads < AD_MAX && adTpl) {
        ads++;
        parts.push(adTpl.innerHTML);
      }
    });
    list.innerHTML = parts.join('');
    stale = true;
    const grouped = shouldGroup(state);
    countEl.textContent = listCountLabel(grantCount(filtered), grouped ? filtered.length : grantCount(filtered));
    emptyEl.hidden = filtered.length > 0;
    list.hidden = filtered.length === 0;
    const remaining = filtered.length - shown;
    moreBtn.hidden = remaining <= 0;
    moreBtn.textContent = moreLabel(remaining, grouped);
    document.dispatchEvent(new CustomEvent('br:rendered'));
    list.querySelectorAll('ins.adsbygoogle:not([data-adsbygoogle-status])').forEach(() => {
      try {
        ((window as unknown as { adsbygoogle: unknown[] }).adsbygoogle ||= []).push({});
      } catch {
        /* 광고 로드 실패는 무시 */
      }
    });
  }

  async function apply(history: 'push' | 'replace' | 'none') {
    syncUI();
    if (history !== 'none') {
      const url = location.pathname + serializeQuery(state);
      if (url !== location.pathname + location.search) {
        history === 'push' ? window.history.pushState(null, '', url) : window.history.replaceState(null, '', url);
      }
    }
    if (isEmptyFilter(state) && !index && root.dataset.today === todayKST()) {
      // 아무 필터도 없고 SSR 기준일이 오늘이면 SSR 목록을 그대로 둔다.
      // 기준일이 지나면(배포 후 날짜 경과) 마감된 공고가 첫 화면에 남으므로 클라이언트에서 다시 정렬한다.
      if (stale) location.reload();
      return;
    }
    try {
      const items = await loadIndex();
      filtered = buildRows(items);
      shown = PAGE;
      renderList();
    } catch {
      countEl.textContent = '목록을 불러오지 못했습니다. 새로고침해 주세요.';
    }
  }

  chips.forEach((chip) =>
    chip.addEventListener('click', () => {
      state = toggleChip(state, chip.dataset.group as FilterGroup, chip.dataset.value ?? '');
      void apply('push');
    }),
  );
  resetBtns.forEach((b) =>
    b.addEventListener('click', () => {
      state = { ...EMPTY_FILTER };
      void apply('push');
    }),
  );

  let timer: number | undefined;
  input.addEventListener('input', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      state = { ...state, q: input.value };
      void apply('replace');
    }, 250);
  });
  input.closest('form')?.addEventListener('submit', (e) => e.preventDefault());

  moreBtn.addEventListener('click', async () => {
    try {
      const items = await loadIndex();
      filtered = buildRows(items);
      shown = Math.max(shown, 0) + PAGE;
      renderList();
    } catch {
      countEl.textContent = '목록을 불러오지 못했습니다. 새로고침해 주세요.';
    }
  });

  window.addEventListener('popstate', () => {
    state = parseQuery(location.search);
    void apply('none');
  });

  syncUI();
  if (!isEmptyFilter(state) || root.dataset.today !== todayKST()) void apply('none');
  else {
    // 필터가 없으면 유휴 시간에 인덱스를 미리 받아 '더 보기'를 즉시 동작시킨다.
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback;
    const prefetch = () => void loadIndex().catch(() => undefined);
    total > PAGE ? (idle ? idle(prefetch) : window.setTimeout(prefetch, 2500)) : undefined;
  }
}

init();
