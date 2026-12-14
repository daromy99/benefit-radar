// AiPromptGuide 의 2탭(🤖 자동 / 📋 1회) 전환.
// JS 가 없으면 두 프롬프트가 위아래로 그대로 보이고 탭 버튼만 숨는다 → 읽는 데는 지장이 없다.
// 프롬프트 복사 버튼은 '지금 선택된 탭'의 프롬프트를 복사하도록 data-copy 값을 바꿔 준다(ai-copy.ts 가 클릭 시점에 읽는다).
document.querySelectorAll<HTMLElement>('[data-ai-tabs]').forEach((root) => {
  const tablist = root.querySelector<HTMLElement>('[data-ai-tablist]');
  const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-ai-tab]'));
  const panels = Array.from(root.querySelectorAll<HTMLElement>('[data-ai-panel]'));
  if (!tablist || tabs.length === 0 || panels.length === 0) return;

  const copyBtn = root.parentElement?.querySelector<HTMLButtonElement>('[data-copy-group] [data-copy]');

  const select = (key: string, focus = false) => {
    let active: HTMLButtonElement | undefined;
    tabs.forEach((tab) => {
      const on = tab.dataset.aiTab === key;
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.tabIndex = on ? 0 : -1;
      if (on) active = tab;
    });
    panels.forEach((panel) => {
      panel.hidden = panel.dataset.aiPanel !== key;
    });
    if (focus) active?.focus();
    const value = active?.dataset.aiPromptValue;
    if (copyBtn && value) copyBtn.dataset.copy = value;
  };

  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab.dataset.aiTab ?? ''));
    tab.addEventListener('keydown', (event) => {
      let next = -1;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (i + 1) % tabs.length;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (i - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      if (next < 0) return;
      event.preventDefault();
      select(tabs[next].dataset.aiTab ?? '', true);
    });
  });

  tablist.hidden = false;
  const initial = tabs.find((t) => t.getAttribute('aria-selected') === 'true') ?? tabs[0];
  select(initial.dataset.aiTab ?? '');
});
