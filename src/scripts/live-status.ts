// 빌드 시점에 렌더된 상태 배지를 브라우저의 KST 오늘 날짜로 다시 계산한다 (엣지케이스 #2).
import { todayKST } from '../lib/date';
import { getStatusView } from '../lib/status';

export function refreshStatuses(root: ParentNode = document): void {
  const today = todayKST();
  root.querySelectorAll<HTMLElement>('[data-status]').forEach((el) => {
    const kind = el.dataset.kind as 'fixed' | 'always' | 'budget' | 'unknown' | 'closed' | undefined;
    if (!kind) return;
    const view = getStatusView(
      {
        kind,
        startDate: el.dataset.start || null,
        endDate: el.dataset.end || null,
        noApply: el.dataset.noapply === '1',
        closed: el.dataset.closed === '1',
      },
      today,
    );
    if (el.textContent !== view.text) el.textContent = view.text;
    if (el.dataset.tone !== view.status) el.dataset.tone = view.status;
  });
  document.dispatchEvent(new CustomEvent('br:status-refreshed'));
}

refreshStatuses();
document.addEventListener('br:rendered', () => refreshStatuses());
