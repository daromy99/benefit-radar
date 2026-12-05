// 마감 알림 배너: 현재 필터(지역·대상)를 자동으로 채우고 /api/subscribe 로 신청한다.
import { AUDIENCES, REGIONS } from '../lib/constants';
import { AUDIENCE_LABELS } from '../lib/labels';
import { parseQuery, type FilterState } from '../lib/filter';

export function conditionFromFilter(state: Pick<FilterState, 'regions' | 'audiences'>): { region: string; target: string } {
  const r = state.regions.length === 1 ? state.regions[0] : '';
  const a = state.audiences.length === 1 ? state.audiences[0] : '';
  return {
    region: (REGIONS as readonly string[]).includes(r) ? r : '전체',
    target: (AUDIENCES as readonly string[]).includes(a) ? a : '전체',
  };
}

function init() {
  const root = document.querySelector<HTMLElement>('[data-subscribe]');
  if (!root) return;
  const form = root.querySelector<HTMLFormElement>('[data-subscribe-form]')!;
  const msg = root.querySelector<HTMLElement>('[data-subscribe-msg]')!;
  const hint = root.querySelector<HTMLElement>('[data-subscribe-hint]')!;
  const region = form.elements.namedItem('region') as HTMLSelectElement;
  const target = form.elements.namedItem('target_group') as HTMLSelectElement;
  const email = form.elements.namedItem('email') as HTMLInputElement;
  const website = form.elements.namedItem('website') as HTMLInputElement;
  const btn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  let dirty = false; // 사용자가 직접 바꾸면 필터 변경으로 덮어쓰지 않는다
  region.addEventListener('change', () => (dirty = true));
  target.addEventListener('change', () => (dirty = true));

  function fill(state: FilterState) {
    if (dirty) return;
    const c = conditionFromFilter(state);
    region.value = c.region;
    target.value = c.target;
    const t = c.target === '전체' ? '전체 대상' : AUDIENCE_LABELS[c.target as keyof typeof AUDIENCE_LABELS];
    hint.textContent = `현재 조건(${c.region === '전체' ? '전체 지역' : c.region} · ${t})으로 채워 두었어요. 새 공고와 마감 D-3 공고가 있는 날에만 하루 1통 보내 드립니다.`;
  }
  fill(parseQuery(location.search));
  document.addEventListener('br:filter', (e) => fill((e as CustomEvent<FilterState>).detail));

  function show(text: string, ok: boolean) {
    msg.hidden = false;
    msg.textContent = text;
    msg.className = `text-sm font-semibold ${ok ? 'text-brand-900' : 'text-red-700'}`;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!email.value.trim() || !email.checkValidity()) {
      show('이메일 주소를 확인해 주세요.', false);
      email.focus();
      return;
    }
    btn.disabled = true;
    show('보내는 중…', true);
    try {
      const res = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: email.value, region: region.value, target_group: target.value, website: website.value }),
      });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
      if (res.ok && j.ok) {
        show(j.message ?? '인증 메일을 보냈습니다.', true);
        email.value = '';
      } else show(j.error ?? '잠시 후 다시 시도해 주세요.', false);
    } catch {
      show('네트워크 오류입니다. 잠시 후 다시 시도해 주세요.', false);
    } finally {
      btn.disabled = false;
    }
  });
}

init();
