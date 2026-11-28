// 공고 상세: 공유 버튼, 서류 체크리스트(localStorage), 마감 상태 실시간 반영.
const root = document.querySelector<HTMLElement>('[data-grant-page]');

// ---- 공유: Web Share API → 클립보드 → 프롬프트 폴백 ----
document.querySelectorAll<HTMLButtonElement>('[data-share]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const url = btn.dataset.url || location.href;
    const title = btn.dataset.title || document.title;
    const msg = document.querySelector<HTMLElement>('[data-share-msg]');
    const say = (t: string) => {
      if (msg) msg.textContent = t;
    };
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return; // 사용자가 공유 창을 닫음
    }
    try {
      await navigator.clipboard.writeText(url);
      say('링크를 복사했습니다.');
    } catch {
      window.prompt('아래 주소를 복사해 공유하세요.', url);
    }
  });
});

// ---- 서류 체크리스트 ----
const list = document.querySelector<HTMLElement>('[data-doc-checklist]');
if (list) {
  const key = `br:docs:${list.dataset.slug}`;
  let saved: string[] = [];
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(v)) saved = v.filter((s): s is string => typeof s === 'string');
  } catch {
    /* 무시 */
  }
  const boxes = list.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
  boxes.forEach((box) => {
    box.checked = saved.includes(box.value);
    box.addEventListener('change', () => {
      const checked = [...boxes].filter((b) => b.checked).map((b) => b.value);
      try {
        localStorage.setItem(key, JSON.stringify(checked));
      } catch {
        /* 저장 불가 — 무시 */
      }
    });
  });
}

// ---- 빌드 이후 마감된 경우 안내 배너 노출 ----
function showClosedBannerIfNeeded() {
  const main = root?.querySelector<HTMLElement>('.status-badge--lg[data-status]');
  const banner = root?.querySelector<HTMLElement>('[data-closed-banner]');
  if (main && banner) banner.hidden = main.dataset.tone !== 'closed';
}
document.addEventListener('br:status-refreshed', showClosedBannerIfNeeded);
showClosedBannerIfNeeded();
