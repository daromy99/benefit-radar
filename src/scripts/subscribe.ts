// 마감 알림 배너: 현재 필터(지역·대상·혜택 유형)를 자동으로 채우고 /api/subscribe 로 신청한다.
// 대상·혜택 유형은 체크박스 다중 선택이며, 각 그룹의 '전체'는 배타적 선택이다.
import { ANY, joinSelection } from '../lib/subscribe/selection';
import { AUDIENCES, BENEFIT_TYPES, REGIONS } from '../lib/constants';
import { AUDIENCE_LABELS, BENEFIT_LABELS } from '../lib/labels';
import { parseQuery, type FilterState } from '../lib/filter';

export function conditionFromFilter(state: Pick<FilterState, 'regions' | 'audiences' | 'types'>): {
  region: string;
  target: string;
  benefitTypes: string;
} {
  const r = state.regions.length === 1 ? state.regions[0] : '';
  return {
    region: (REGIONS as readonly string[]).includes(r) ? r : ANY,
    target: joinSelection(state.audiences, AUDIENCES),
    benefitTypes: joinSelection(state.types, BENEFIT_TYPES),
  };
}

interface ChipGroup {
  name: string;
  anyBox: HTMLInputElement;
  boxes: HTMLInputElement[];
}

function init() {
  const root = document.querySelector<HTMLElement>('[data-subscribe]');
  if (!root) return;
  const form = root.querySelector<HTMLFormElement>('[data-subscribe-form]')!;
  const msg = root.querySelector<HTMLElement>('[data-subscribe-msg]')!;
  const hint = root.querySelector<HTMLElement>('[data-subscribe-hint]')!;
  const region = form.elements.namedItem('region') as HTMLSelectElement;
  const email = form.elements.namedItem('email') as HTMLInputElement;
  const website = form.elements.namedItem('website') as HTMLInputElement;
  const btn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const details = root.querySelector<HTMLDetailsElement>('details');
  let dirty = false; // 사용자가 직접 바꾸면 필터 변경으로 덮어쓰지 않는다

  // 상단 CTA·안내 카드의 '알림 신청' 링크처럼 #subscribe 로 들어오면 접힌 폼을 펼치고 이메일 칸으로 이동한다.
  function openAndFocus() {
    if (details && !details.open) details.open = true;
    root.scrollIntoView({ behavior: 'smooth', block: 'start' });
    // 스크롤이 끝난 뒤 포커스를 옮긴다(포커스가 스크롤을 다시 튀기지 않게 preventScroll).
    window.setTimeout(() => {
      email.focus({ preventScroll: true });
      if (typeof history.replaceState === 'function') {
        history.replaceState(null, '', `${location.pathname}${location.search}#subscribe`);
      }
    }, 350);
  }

  for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-cta-subscribe]'))) {
    const url = new URL(a.href, location.href);
    if (url.pathname !== location.pathname || url.search !== location.search || url.hash !== '#subscribe') continue;
    a.addEventListener('click', (e) => {
      e.preventDefault();
      openAndFocus();
    });
  }

  if (location.hash === '#subscribe') openAndFocus();

  const groups: ChipGroup[] = Array.from(root.querySelectorAll<HTMLElement>('[data-chip-group]')).map((el) => {
    const boxes = Array.from(el.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
    return {
      name: el.dataset.chipGroup ?? '',
      anyBox: boxes.find((b) => b.value === ANY)!,
      boxes,
    };
  });
  const groupOf = (name: string) => groups.find((g) => g.name === name)!;

  /** 그룹에서 실제로 고른 값('전체' 제외). */
  const picked = (g: ChipGroup): string[] => g.boxes.filter((b) => b.checked && b.value !== ANY).map((b) => b.value);

  /** 값 배열로 그룹 상태를 맞춘다. 아무것도 없거나 전부 고르면 '전체'. */
  function setGroup(g: ChipGroup, values: readonly string[]) {
    const all = values.length === 0 || g.boxes.every((b) => b.value === ANY || values.indexOf(b.value) !== -1);
    g.anyBox.checked = all;
    for (const b of g.boxes) if (b !== g.anyBox) b.checked = !all && values.indexOf(b.value) !== -1;
  }

  function labelsFor(name: string, values: readonly string[]): string {
    const map = name === 'benefit_types' ? BENEFIT_LABELS : AUDIENCE_LABELS;
    if (!values.length) return name === 'benefit_types' ? '전체 유형' : '전체 대상';
    return values.map((v) => map[v as keyof typeof map] ?? v).join(' · ');
  }

  function updateHint() {
    const t = picked(groupOf('target_group'));
    const b = picked(groupOf('benefit_types'));
    const r = region.value === ANY ? '전체 지역' : region.value;
    hint.textContent = `현재 조건(${r} · ${labelsFor('target_group', t)} · ${labelsFor('benefit_types', b)})으로 채워 두었어요. 새 공고와 마감 D-3 공고가 있는 날에만 하루 1통 보내 드립니다.`;
  }

  region.addEventListener('change', () => {
    dirty = true;
    updateHint();
  });

  for (const g of groups) {
    for (const box of g.boxes) {
      box.addEventListener('change', () => {
        dirty = true;
        if (box === g.anyBox) {
          if (box.checked) for (const b of g.boxes) if (b !== g.anyBox) b.checked = false;
          else box.checked = true; // '전체'를 끄면 아무것도 아닌 상태 → '전체'로 되돌린다
        } else if (box.checked) {
          g.anyBox.checked = false; // 개별 선택 시 '전체' 해제
        } else if (!picked(g).length) {
          g.anyBox.checked = true; // 모두 해제하면 '전체'
        }
        updateHint();
      });
    }
  }

  function fill(state: FilterState) {
    if (dirty) return;
    const c = conditionFromFilter(state);
    region.value = c.region;
    setGroup(groupOf('target_group'), c.target === ANY ? [] : c.target.split(','));
    setGroup(groupOf('benefit_types'), c.benefitTypes === ANY ? [] : c.benefitTypes.split(','));
    updateHint();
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
        // 배열로 보낸다(빈 배열 = 전체). 서버는 쉼표 문자열·'전체'도 받아 준다.
        body: JSON.stringify({
          email: email.value,
          region: region.value,
          target_group: picked(groupOf('target_group')),
          benefit_types: picked(groupOf('benefit_types')),
          website: website.value,
        }),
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
