// /saved: localStorage 의 관심 공고를 인덱스에서 찾아 보여준다.
import { renderCardHtml } from '../lib/card-html';
import { todayKST } from '../lib/date';
import { sortGrants, type GrantIndexItem } from '../lib/filter';
import { getFavs } from './favorites';

const root = document.querySelector<HTMLElement>('[data-saved]');
if (root) {
  const list = root.querySelector<HTMLElement>('[data-saved-list]')!;
  const empty = root.querySelector<HTMLElement>('[data-saved-empty]')!;
  const count = root.querySelector<HTMLElement>('[data-saved-count]')!;
  let index: GrantIndexItem[] | null = null;

  const render = () => {
    const favs = getFavs();
    const today = todayKST();
    const items = sortGrants((index ?? []).filter((g) => favs.includes(g.id)), today);
    list.innerHTML = items.map((it) => renderCardHtml(it, today)).join('');
    empty.hidden = items.length > 0;
    count.textContent = `${items.length}개 저장됨`;
    document.dispatchEvent(new CustomEvent('br:rendered'));
  };

  fetch('/grants-index.json')
    .then((r) => (r.ok ? (r.json() as Promise<GrantIndexItem[]>) : Promise.reject(new Error(String(r.status)))))
    .then((j) => {
      index = j;
      render();
    })
    .catch(() => {
      count.textContent = '목록을 불러오지 못했습니다. 새로고침해 주세요.';
    });
  // 별을 해제하면 목록에서도 사라지게
  document.addEventListener('br:favs-changed', () => index && render());
}
