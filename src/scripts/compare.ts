// ‘지금 해지 vs 만료까지 유지’ 비교기 화면. 입력하는 즉시 다시 계산하며 아무것도 저장하지 않는다.
import { chicken, won } from '../lib/money/calc';
import { checkCompare, compare, compareHeadline, type CompareField, type CompareInput } from '../lib/money/compare';
import { parseFee } from '../lib/money/validate';
import { $, feeText, setText } from './dom';

const FIELDS: readonly CompareField[] = ['currentFee', 'months', 'penalty', 'nextFee'];
const EXAMPLE: Record<CompareField, string> = { currentFee: '38,500', months: '8', penalty: '90,000', nextFee: '22,000' };

export function initCompare(onSave: (input: CompareInput) => void): void {
  const root = $('[data-compare]');
  const field = (name: CompareField) => $<HTMLInputElement>(`[name="${name}"]`, root);
  let current: CompareInput | null = null;

  function update(): void {
    const { input, errors } = checkCompare({
      currentFee: field('currentFee').value,
      months: field('months').value,
      penalty: field('penalty').value,
      nextFee: field('nextFee').value,
    });
    for (const name of FIELDS) {
      setText($(`[data-compare-error="${name}"]`, root), errors[name]);
      if (errors[name]) field(name).setAttribute('aria-invalid', 'true');
      else field(name).removeAttribute('aria-invalid');
    }
    current = input;
    $('[data-compare-empty]', root).hidden = input !== null;
    $('[data-compare-result]', root).hidden = input === null;
    if (!input) return setText($('[data-compare-headline]', root), '');

    const r = compare(input);
    setText($('[data-compare-headline]', root), compareHeadline(r));
    setText($('[data-compare-chicken]', root), chicken(r.diff));
    $('[data-total="cancel"]', root).textContent = won(r.cancelTotal);
    $('[data-total="keep"]', root).textContent = won(r.keepTotal);
    $('[data-how="cancel"]', root).textContent = `위약금 ${won(input.penalty)} + ${won(input.nextFee)} × ${input.months}개월`;
    $('[data-how="keep"]', root).textContent = `${won(input.currentFee)} × ${input.months}개월`;
    for (const side of ['cancel', 'keep'] as const) {
      $(`[data-side="${side}"]`, root).toggleAttribute('data-cheaper', r.cheaper === side);
      $(`[data-cheaper-badge="${side}"]`, root).hidden = r.cheaper !== side;
    }
    $('[data-compare-zero]', root).hidden = input.months !== 0;
  }

  root.addEventListener('input', update);
  root.addEventListener('change', (e) => {
    const target = e.target as HTMLInputElement;
    const fee = target.name === 'months' ? undefined : parseFee(target.value);
    if (fee !== undefined) target.value = feeText(fee);
  });
  $('[data-compare-example]', root).addEventListener('click', () => {
    for (const name of FIELDS) field(name).value = EXAMPLE[name];
    update();
  });
  $('[data-compare-save]', root).addEventListener('click', () => {
    if (current) onSave(current);
  });
  update(); // 뒤로 가기로 되살아난 입력값
}
