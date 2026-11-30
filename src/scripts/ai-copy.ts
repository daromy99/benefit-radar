// "AI 에이전트 연결" 안내 박스의 복사 버튼. 클립보드 → 프롬프트 폴백. JS 가 꺼져 있으면 버튼은 숨겨진 채로 두고 주소는 그대로 보인다.
document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((btn) => {
  btn.hidden = false;
  const label = btn.textContent ?? '복사';
  let timer: number | undefined;
  btn.addEventListener('click', async () => {
    const text = btn.dataset.copy ?? '';
    const status = btn.closest('[data-copy-group]')?.querySelector<HTMLElement>('[data-copy-msg]');
    let done = false;
    try {
      await navigator.clipboard.writeText(text);
      done = true;
    } catch {
      window.prompt('아래 내용을 복사해 사용하세요.', text);
    }
    if (!done) return;
    btn.textContent = '복사됨 ✓';
    if (status) status.textContent = '클립보드에 복사했습니다.';
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      btn.textContent = label;
      if (status) status.textContent = '';
    }, 2000);
  });
});
