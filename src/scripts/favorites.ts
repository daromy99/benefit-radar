// 관심 공고: localStorage. 접근이 막혀도(사생활 보호 모드 등) 페이지는 정상 동작해야 한다.
const KEY = 'br:favs';

export function getFavs(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

function write(list: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* 저장 불가 — 무시 */
  }
}

export function toggleFav(id: string): boolean {
  const favs = getFavs();
  const on = !favs.includes(id);
  write(on ? [...favs, id] : favs.filter((f) => f !== id));
  return on;
}

export function syncFavButtons(root: ParentNode = document): void {
  const favs = new Set(getFavs());
  root.querySelectorAll<HTMLElement>('[data-fav-id]').forEach((btn) => {
    const on = favs.has(btn.dataset.favId ?? '');
    btn.setAttribute('aria-pressed', String(on));
    const icon = btn.querySelector('.fav-icon');
    if (icon) icon.textContent = on ? '★' : '☆';
    const text = btn.querySelector('.fav-text');
    if (text) text.textContent = on ? '관심 공고 저장됨' : '관심 공고 저장';
  });
}

document.addEventListener('click', (e) => {
  const btn = (e.target as Element | null)?.closest<HTMLElement>('[data-fav-id]');
  if (!btn) return;
  e.preventDefault();
  toggleFav(btn.dataset.favId ?? '');
  syncFavButtons();
  document.dispatchEvent(new CustomEvent('br:favs-changed'));
});
document.addEventListener('br:rendered', () => syncFavButtons());
syncFavButtons();
