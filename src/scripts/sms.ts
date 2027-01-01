// 안내 문자 붙여넣기 진단 화면. 원문은 이 화면의 입력칸에만 잠깐 있고, 붙여넣는 즉시 번호를 가린다.
// 저장소에는 이용자가 확인한 항목만 들어가고 문자 내용은 어디에도 저장하지 않는다.
import { addDays, formatDotted } from '../lib/date';
import { chicken, estimate, formula, won } from '../lib/money/calc';
import { analyzeSms, dateChoices, maskPersonal, sampleSms, sureDate, type SmsAnalysis } from '../lib/money/sms';
import { TEMPLATES } from '../lib/money/templates';
import type { LeakKind } from '../lib/money/types';
import { isItemDate, isLeakKind, parseFee, validateDraft, type Draft, type DraftInput } from '../lib/money/validate';
import { $, feeText, setText } from './dom';

type FieldName = 'name' | 'endDate' | 'currentFee' | 'afterFee';
const FIELDS: readonly FieldName[] = ['name', 'endDate', 'currentFee', 'afterFee'];

/** save 는 저장에 실패하면 이용자에게 보여 줄 오류 문구를 돌려준다. */
export function initSms(today: () => string, save: (draft: Draft) => string | null): void {
  const root = $('[data-sms]');
  const text = $<HTMLTextAreaElement>('[data-sms-text]', root);
  const panel = $('[data-sms-result]', root);
  const field = (name: FieldName) => $<HTMLInputElement>(`[name="sms-${name}"]`, panel);
  let found: SmsAnalysis | null = null;
  /** 아직 이용자가 손대지 않은, 자동으로 고른 날짜 */
  let autoDate = '';

  function selectedKind(): LeakKind | null {
    const v = panel.querySelector<HTMLInputElement>('[name="sms-kind"]:checked')?.value;
    return isLeakKind(v) ? v : null;
  }

  function maskInput(): void {
    const masked = maskPersonal(text.value);
    if (masked !== text.value) text.value = masked;
  }

  /** 누르면 입력칸을 채우는 후보 버튼. 칸의 값과 같으면 눌린 상태로 보인다. */
  function renderChips(name: 'endDate' | 'currentFee' | 'afterFee', choices: Array<{ value: string; label: string; note: string }>): void {
    const box = $(`[data-chips="${name}"]`, panel);
    box.replaceChildren(
      ...choices.map(({ value, label, note }) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip';
        chip.dataset.value = value;
        const strong = document.createElement('strong');
        strong.textContent = label;
        const small = document.createElement('span');
        small.textContent = note;
        chip.append(strong, small);
        chip.addEventListener('click', () => {
          field(name).value = value;
          if (name === 'endDate') autoDate = '';
          clearError(name);
          refresh();
        });
        return chip;
      }),
    );
    box.hidden = choices.length === 0;
  }

  function renderChoices(): void {
    if (!found) return;
    const kind = selectedKind();
    const t = TEMPLATES[kind ?? 'mobile'];
    $('[data-sms-label="date"]', panel).textContent = kind ? t.dateLabel : '날짜';
    $('[data-sms-label="current"]', panel).textContent = t.currentLabel;
    $('[data-sms-label="after"]', panel).textContent = kind ? t.afterLabel : '종료 후 월 요금';
    setText($('[data-sms-date-help]', panel), kind && t.dateHelp);

    const dates = dateChoices(found.dates, kind);
    renderChips('endDate', dates.map((d) => ({ value: d.ymd, label: formatDotted(d.ymd), note: d.note })));
    setText(
      $('[data-sms-date-note]', panel),
      dates.length === 0 ? '문자에서 날짜를 찾지 못했습니다. 직접 골라 주세요.' : dates.length > 1 ? '날짜 후보가 여러 개입니다. 맞는 날짜를 눌러 주세요.' : '맞는 날짜인지 확인하고 눌러 주세요.',
    );
    const sure = sureDate(found.dates, kind) ?? '';
    if (field('endDate').value === autoDate) field('endDate').value = autoDate = sure;

    const fees = found.amounts.map((a) => ({ value: feeText(a.value), label: won(a.value), note: a.context }));
    renderChips('afterFee', fees);
    const free = /무료/.test(found.masked) && !found.amounts.some((a) => a.value === 0);
    renderChips('currentFee', free ? [...fees, { value: '0', label: '0원', note: '무료 이용 중' }] : fees);
    setText($('[data-sms-fee-note]', panel), fees.length === 0 ? '문자에서 금액을 찾지 못했습니다. 모르면 비워 두어도 됩니다.' : '어느 금액이 현재 요금이고 종료 후 요금인지 골라 주세요.');
    refresh();
  }

  function refresh(): void {
    for (const name of ['endDate', 'currentFee', 'afterFee'] as const) {
      const value = field(name).value;
      for (const chip of panel.querySelectorAll<HTMLElement>(`[data-chips="${name}"] .chip`)) {
        chip.setAttribute('aria-pressed', String(chip.dataset.value === value));
      }
    }
    const date = field('endDate').value;
    const now = today();
    let check = '날짜를 고르면 보여 드립니다.';
    if (isItemDate(date)) {
      const d7 = addDays(date, -7);
      check = `${formatDotted(d7)} (D-7)`;
      if (date < now) check += ' · 이미 지난 날짜입니다';
      else if (d7 < now) check += ' · 이미 지났으니 오늘 확인하세요';
    }
    $('[data-sms-check]', panel).textContent = check;

    const fees = { currentFee: parseFee(field('currentFee').value) ?? null, afterFee: parseFee(field('afterFee').value) ?? null };
    const e = estimate(fees);
    const amount = $('[data-sms-amount]', panel);
    amount.textContent = e ? (e.annualExtra > 0 ? `+${won(e.annualExtra)}` : '없음') : '두 요금을 고르면 계산합니다.';
    amount.toggleAttribute('data-leak', e !== null && e.annualExtra > 0);
    setText($('[data-sms-chicken]', panel), e && chicken(e.annualExtra));
    setText($('[data-sms-formula]', panel), formula(fees));
  }

  function clearError(name: FieldName): void {
    setText($(`[data-sms-error="${name}"]`, panel), '');
    field(name).removeAttribute('aria-invalid');
  }

  function clearErrors(): void {
    for (const box of panel.querySelectorAll<HTMLElement>('[data-sms-error]')) setText(box, '');
    for (const name of FIELDS) field(name).removeAttribute('aria-invalid');
  }

  function analyze(): void {
    maskInput();
    setText($('[data-sms-message]', root), text.value.trim() ? '' : '문자를 붙여넣거나 ‘샘플 문자로 체험’을 눌러 주세요.');
    panel.hidden = !text.value.trim();
    if (panel.hidden) return text.focus();

    found = analyzeSms(text.value, today());
    clearErrors();
    $('[data-sms-masked]', panel).textContent = found.masked;
    setText($('[data-sms-keywords]', panel), found.keywords.length > 0 ? `찾은 단서: ${found.keywords.join(' · ')}` : '');
    for (const radio of panel.querySelectorAll<HTMLInputElement>('[name="sms-kind"]')) {
      radio.checked = radio.value === found.sureKind;
      $(`[data-sms-hit="${radio.value}"]`, panel).hidden = !found.kinds.includes(radio.value as LeakKind);
    }
    setText($('[data-sms-kind-note]', panel), found.sureKind ? '' : '종류가 분명하지 않습니다. 직접 골라 주세요.');
    for (const name of FIELDS) field(name).value = '';
    field('name').value = found.name;
    autoDate = '';
    renderChoices();
    panel.scrollIntoView({ block: 'nearest' });
    panel.focus({ preventScroll: true });
  }

  function reset(): void {
    text.value = '';
    found = null;
    panel.hidden = true;
    // 숨긴 화면에도 문자 조각을 남겨 두지 않는다.
    $('[data-sms-masked]', panel).textContent = '';
    for (const box of panel.querySelectorAll('[data-chips]')) box.replaceChildren();
    setText($('[data-sms-keywords]', panel), '');
  }

  function register(): void {
    clearErrors();
    const kind = selectedKind();
    const input: DraftInput = {
      kind: kind ?? '',
      name: field('name').value,
      endDate: field('endDate').value,
      currentFee: field('currentFee').value,
      afterFee: field('afterFee').value,
      memo: '',
    };
    const checked = validateDraft(input);
    if (checked.ok) {
      const error = save(checked.draft);
      if (error) setText($('[data-sms-error="form"]', panel), error);
      else reset();
      return;
    }
    let first: HTMLElement | null = null;
    if (checked.errors.kind) {
      setText($('[data-sms-error="kind"]', panel), checked.errors.kind);
      first = $('[name="sms-kind"]', panel);
    }
    for (const name of FIELDS) {
      const message = checked.errors[name];
      if (!message) continue;
      setText($(`[data-sms-error="${name}"]`, panel), message);
      field(name).setAttribute('aria-invalid', 'true');
      first ??= field(name);
    }
    first?.focus();
  }

  // 붙여넣기는 글자가 들어온 직후에, 직접 입력은 칸을 벗어날 때 가린다 (입력 중 커서가 튀지 않게).
  text.addEventListener('input', (e) => {
    if ((e as InputEvent).inputType !== 'insertText' && !(e as InputEvent).isComposing) maskInput();
  });
  text.addEventListener('change', maskInput);
  $('[data-sms-analyze]', root).addEventListener('click', analyze);
  $('[data-sms-sample]', root).addEventListener('click', () => {
    text.value = sampleSms(today());
    analyze();
  });
  $('[data-sms-clear]', root).addEventListener('click', () => {
    reset();
    text.focus();
  });
  $('[data-sms-register]', panel).addEventListener('click', register);
  panel.addEventListener('change', (e) => {
    const target = e.target as HTMLInputElement;
    if (target.name === 'sms-kind') {
      setText($('[data-sms-kind-note]', panel), '');
      setText($('[data-sms-error="kind"]', panel), '');
      renderChoices();
      return;
    }
    if (target.name === 'sms-currentFee' || target.name === 'sms-afterFee') {
      const fee = parseFee(target.value);
      if (fee !== undefined) target.value = feeText(fee);
    }
    refresh();
  });
  panel.addEventListener('input', (e) => {
    const name = FIELDS.find((f) => `sms-${f}` === (e.target as HTMLInputElement).name);
    if (name) clearError(name);
    if (name === 'endDate') autoDate = '';
    refresh();
  });
}
