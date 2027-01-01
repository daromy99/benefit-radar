// 메인 화면 동작. 서버 요청은 한 건도 하지 않는다 — 읽고 쓰는 곳은 localStorage 뿐이다.
// 이용자가 적은 글자는 항상 textContent 로만 넣는다.
import { diffDays, todayKST } from '../lib/date';
import { buildIcs, eventsFor, googleCalendarUrl } from '../lib/money/calendar';
import { estimate, formula, summarize, won } from '../lib/money/calc';
import { countThisMonth, shareText } from '../lib/money/share';
import {
  MAX_BACKUP_BYTES,
  addItem,
  loadStore,
  parseBackup,
  removeItem,
  saveStore,
  toBackup,
  updateItem,
  STORAGE_KEY,
  type KeyValue,
  type LoadResult,
} from '../lib/money/store';
import { TEMPLATES } from '../lib/money/templates';
import type { LeakKind, MoneyItem, StoreData } from '../lib/money/types';
import { LIMITS, isLeakKind, parseFee, validateDraft, type DraftInput, type FieldErrors } from '../lib/money/validate';

function $<T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`missing element: ${selector}`);
  return el;
}

/** localStorage 접근 자체가 예외를 던지는 환경이 있어 호출할 때마다 꺼낸다. */
const kv: KeyValue = {
  getItem: (k) => window.localStorage.getItem(k),
  setItem: (k, v) => window.localStorage.setItem(k, v),
};

const app = $('[data-app]');
const form = $<HTMLFormElement>('[data-form]');
const result = $('[data-result]');
/** 저장 결과 패널과 '내 캘린더' 에 하나씩 있다. */
const icsButtons = document.querySelectorAll<HTMLButtonElement>('[data-export-ics]');
const SAVE_FAILED = '이 브라우저에 저장하지 못했습니다. 시크릿 모드이거나 저장 공간이 부족할 수 있습니다. 일반 창에서 다시 시도해 주세요.';

let data: StoreData;
let editingId: string | null = null;
/** 저장 직후 결과를 보여 주는 항목 */
let resultId: string | null = null;

const nowIso = () => new Date().toISOString();

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------- 저장소 ----------

function showStorageNotice(loaded: LoadResult): void {
  const messages = {
    ok: '',
    damaged: '저장된 항목을 읽지 못했습니다. 원본은 지우지 않고 따로 보관해 두었습니다. 백업 파일이 있다면 아래 ‘JSON 복원’으로 되돌릴 수 있습니다.',
    unavailable: '이 브라우저에서는 저장 기능을 쓸 수 없습니다. 시크릿 모드라면 일반 창에서 열어 주세요.',
  };
  $('[data-storage-message]').textContent = messages[loaded.status];
  $('[data-storage-notice]').hidden = loaded.status === 'ok';
  const button = $<HTMLButtonElement>('[data-download-damaged]');
  button.hidden = loaded.status !== 'damaged';
  if (loaded.status === 'damaged') {
    button.onclick = () => download('money-leak-calendar-damaged.txt', loaded.raw, 'text/plain');
  }
}

/** 다른 탭에서 바꾼 내용을 덮어쓰지 않도록, 바꾸기 직전에 저장소를 다시 읽는다. */
function commit(change: (current: StoreData) => StoreData): boolean {
  const next = change(loadStore(kv).data);
  if (!saveStore(kv, next)) return false;
  data = next;
  return true;
}

// ---------- 그리기 ----------

function clone(templateId: string): HTMLElement {
  const fragment = $<HTMLTemplateElement>(templateId).content.cloneNode(true) as DocumentFragment;
  return fragment.firstElementChild as HTMLElement;
}

function shortDate(ymd: string, today: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return y === Number(today.slice(0, 4)) ? `${m}월 ${d}일` : `${y}년 ${m}월 ${d}일`;
}

function renderEvents(list: HTMLElement, item: MoneyItem, today: string): void {
  list.replaceChildren(
    ...eventsFor(item).map((ev) => {
      const row = clone('#tpl-event');
      const date = shortDate(ev.date, today);
      const past = ev.date < today;
      $('[data-stage]', row).textContent = `${ev.stage.tag} ${ev.stage.label}`;
      $('[data-date]', row).textContent = date;
      const link = $<HTMLAnchorElement>('[data-google]', row);
      link.hidden = past;
      $('[data-past]', row).hidden = !past;
      if (!past) {
        link.href = googleCalendarUrl(ev);
        link.setAttribute('aria-label', `${item.name} ${ev.stage.tag} ${date} 일정을 Google 캘린더에 추가 (새 창)`);
      }
      return row;
    }),
  );
}

function dday(item: MoneyItem, today: string): string {
  const left = diffDays(today, item.endDate);
  if (left === 0) return '오늘 종료';
  return left > 0 ? `D-${left}` : `${-left}일 지남`;
}

function renderItem(item: MoneyItem, today: string): HTMLElement {
  const el = clone('#tpl-item');
  const [, month, day] = item.endDate.split('-').map(Number);
  const e = estimate(item);
  const badge = $('[data-badge]', el);

  el.dataset.id = item.id;
  $('[data-tile]', el).toggleAttribute('data-past', item.endDate < today);
  $('[data-month]', el).textContent = `${month}월`;
  $('[data-day]', el).textContent = String(day);
  $('[data-kind]', el).textContent = TEMPLATES[item.kind].label;
  $('[data-dday]', el).textContent = item.endDate.slice(0, 4) === today.slice(0, 4) ? dday(item, today) : `${item.endDate.slice(0, 4)}년 · ${dday(item, today)}`;
  $('[data-name]', el).textContent = item.name;

  if (!e) {
    badge.textContent = '확인 필요';
    badge.dataset.tone = 'check';
  } else if (e.annualExtra > 0) {
    badge.textContent = `12개월 예상 +${won(e.annualExtra)}`;
    badge.dataset.tone = 'leak';
  } else {
    badge.textContent = '예상 추가 지출 없음';
  }
  $('[data-formula]', el).textContent = e ? (formula(item) ?? '') : missingFee(item);
  $('[data-memo]', el).textContent = item.memo;
  renderEvents($('[data-events]', el), item, today);

  const edit = $('[data-edit]', el);
  const remove = $('[data-delete]', el);
  edit.setAttribute('aria-label', `${item.name} 수정`);
  remove.setAttribute('aria-label', `${item.name} 삭제`);
  edit.addEventListener('click', () => startEdit(item));
  remove.addEventListener('click', () => deleteItem(item));
  return el;
}

function missingFee(item: MoneyItem): string {
  const t = TEMPLATES[item.kind];
  const missing = [item.currentFee === null && t.currentLabel, item.afterFee === null && t.afterLabel].filter(Boolean);
  return `${missing.join(', ')}을 확인해 채우면 예상 추가 지출을 계산합니다.`;
}

/** 다가오는 날짜가 먼저, 지난 항목은 뒤로. */
function sorted(items: readonly MoneyItem[], today: string): MoneyItem[] {
  return [...items].sort((a, b) => {
    const pastA = a.endDate < today;
    const pastB = b.endDate < today;
    if (pastA !== pastB) return pastA ? 1 : -1;
    return pastA ? b.endDate.localeCompare(a.endDate) : a.endDate.localeCompare(b.endDate);
  });
}

function renderResult(today: string): void {
  const item = data.items.find((it) => it.id === resultId);
  result.hidden = !item;
  if (!item) return;
  const e = estimate(item);
  $('[data-result-title]').textContent = `‘${item.name}’ 저장했습니다`;
  $('[data-result-estimate]').hidden = !e || e.annualExtra === 0;
  $('[data-result-amount]').textContent = e ? `+${won(e.annualExtra)}` : '';
  $('[data-result-formula]').textContent = formula(item) ?? '';
  const message = $('[data-result-message]');
  message.textContent = !e ? `확인 필요: ${missingFee(item)}` : '종료 후 요금이 같거나 내려가서 예상 추가 지출이 없습니다.';
  message.hidden = e !== null && e.annualExtra > 0;
  renderEvents($('[data-result-events]'), item, today);
}

function render(): void {
  const today = todayKST();
  const { items } = data;
  const has = items.length > 0;
  const sum = summarize(items);

  $('[data-empty]').hidden = has;
  $('[data-has-items]').hidden = !has;
  $('[data-sum-count]').textContent = `${sum.count}개`;
  $('[data-sum-check]').textContent = `${sum.needsCheck}개`;
  $('[data-sum-extra]').textContent = won(sum.annualExtra);
  $('[data-list]').replaceChildren(...sorted(items, today).map((it) => renderItem(it, today)));

  for (const button of icsButtons) button.disabled = !has;
  $<HTMLButtonElement>('[data-export-json]').disabled = !has && data.holds.length === 0;
  $<HTMLButtonElement>('[data-share]').disabled = !has;
  if (has) $('[data-share-preview]').textContent = currentShareText();

  const registered = new Set(items.map((it) => it.kind));
  let suggestions = 0;
  for (const li of document.querySelectorAll<HTMLElement>('[data-suggest-kind]')) {
    li.hidden = registered.has(li.dataset.suggestKind as LeakKind);
    if (!li.hidden) suggestions += 1;
  }
  $('[data-suggest]').hidden = !has || suggestions === 0;
  renderResult(today);
}

function setStatus(message: string): void {
  $('[data-status]').textContent = message;
}

// ---------- 폼 ----------

const FIELDS = ['name', 'endDate', 'currentFee', 'afterFee', 'memo'] as const;

function input(name: (typeof FIELDS)[number]): HTMLInputElement | HTMLTextAreaElement {
  return form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement;
}

function selectedKind(): LeakKind {
  const v = new FormData(form).get('kind');
  return isLeakKind(v) ? v : 'mobile';
}

function applyKindLabels(): void {
  const t = TEMPLATES[selectedKind()];
  $('[data-label="date"]').textContent = t.dateLabel;
  $('[data-label="current"]').textContent = t.currentLabel;
  $('[data-label="after"]').textContent = t.afterLabel;
  input('name').placeholder = t.namePlaceholder;
}

/** 종류를 바꿀 때: 이용자가 직접 적은 요금은 그대로 두고, 자동으로 채운 0원만 넣거나 뺀다. */
let autoFilledFee = '';
function applyDefaultFee(): void {
  const field = input('currentFee');
  if (field.value !== autoFilledFee) return;
  const fee = TEMPLATES[selectedKind()].defaultCurrentFee;
  autoFilledFee = fee === null ? '' : String(fee);
  field.value = autoFilledFee;
}

function selectKind(kind: LeakKind): void {
  $<HTMLInputElement>(`input[name="kind"][value="${kind}"]`, form).checked = true;
  applyKindLabels();
}

function showErrors(errors: FieldErrors): void {
  let first: HTMLElement | null = null;
  for (const name of FIELDS) {
    const message = errors[name];
    const box = $(`[data-error="${name}"]`);
    box.textContent = message ?? '';
    box.hidden = !message;
    if (message) {
      input(name).setAttribute('aria-invalid', 'true');
      first ??= input(name);
    } else input(name).removeAttribute('aria-invalid');
  }
  first?.focus();
}

function showFormError(message: string): void {
  const box = $('[data-form-error]');
  box.textContent = message;
  box.hidden = !message;
}

function setEditing(item: MoneyItem | null): void {
  editingId = item?.id ?? null;
  $('[data-form-title]').textContent = item ? `‘${item.name}’ 수정하기` : '종료일 등록하기';
  $('[data-submit]').textContent = item ? '수정한 내용 저장하기' : '저장하기';
  $('[data-cancel]').hidden = !item;
}

function resetForm(kind: LeakKind): void {
  form.reset();
  autoFilledFee = '';
  selectKind(kind);
  applyDefaultFee();
  showErrors({});
  showFormError('');
  setEditing(null);
}

const feeText = (fee: number | null) => (fee === null ? '' : fee.toLocaleString('ko-KR'));

function startEdit(item: MoneyItem): void {
  resetForm(item.kind);
  setEditing(item);
  input('name').value = item.name;
  input('endDate').value = item.endDate;
  input('currentFee').value = feeText(item.currentFee);
  input('afterFee').value = feeText(item.afterFee);
  input('memo').value = item.memo;
  // 수정 중에는 종류를 바꿔도 요금을 자동으로 손대지 않는다.
  autoFilledFee = '\0';
  resultId = null;
  result.hidden = true;
  $('#register').scrollIntoView();
  input('name').focus({ preventScroll: true });
}

function deleteItem(item: MoneyItem): void {
  if (!window.confirm(`‘${item.name}’ 항목을 삭제할까요?\n캘린더에 이미 넣은 일정은 자동으로 지워지지 않습니다.`)) return;
  if (!commit((d) => removeItem(d, item.id))) return setStatus(SAVE_FAILED);
  if (editingId === item.id) resetForm(item.kind);
  render();
  setStatus(`‘${item.name}’ 항목을 삭제했습니다. 캘린더에 넣은 일정이 있다면 직접 지워 주세요.`);
}

function submit(event: SubmitEvent): void {
  event.preventDefault();
  const raw = Object.fromEntries(new FormData(form)) as unknown as DraftInput;
  const checked = validateDraft(raw);
  showErrors(checked.ok ? {} : checked.errors);
  showFormError('');
  if (!checked.ok) return;

  const id = editingId ?? newId();
  const current = loadStore(kv).data;
  // 다른 탭에서 지운 항목을 수정하던 중이면 새 항목으로 저장한다.
  const exists = current.items.some((it) => it.id === id);
  if (!exists && current.items.length >= LIMITS.items) {
    return showFormError(`항목은 ${LIMITS.items}개까지 저장할 수 있습니다.`);
  }
  const moved = current.items.some((it) => it.id === id && it.endDate !== checked.draft.endDate);
  if (!commit((d) => (exists ? updateItem(d, id, checked.draft, nowIso()) : addItem(d, checked.draft, id, nowIso())))) {
    return showFormError(SAVE_FAILED);
  }

  $('[data-storage-notice]').hidden = true;
  resetForm(checked.draft.kind);
  resultId = id;
  render();
  $('[data-result-moved]').hidden = !moved;
  setStatus('');
  result.scrollIntoView({ block: 'nearest' });
  result.focus({ preventScroll: true });
}

// ---------- 내보내기 · 가져오기 · 공유 ----------

function download(filename: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  // 모바일 Safari 는 클릭 뒤에 파일을 읽으므로 바로 해제하지 않는다.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function importBackup(file: File): Promise<void> {
  if (file.size > MAX_BACKUP_BYTES) return setStatus('복원하지 않았습니다. 파일이 너무 큽니다.');
  let text: string;
  try {
    text = await file.text();
  } catch {
    return setStatus('파일을 읽지 못했습니다. 다시 골라 주세요.');
  }
  const parsed = parseBackup(text);
  if (!parsed.ok) return setStatus(`복원하지 않았습니다. ${parsed.error} 지금 저장된 항목은 그대로입니다.`);

  const before = loadStore(kv).data.items.length;
  const after = parsed.data.items.length;
  if (before > 0 && !window.confirm(`지금 저장된 ${before}개 항목을 백업 파일의 ${after}개 항목으로 바꿀까요?\n지금 항목은 사라집니다.`)) {
    return setStatus('복원을 취소했습니다.');
  }
  if (!commit(() => parsed.data)) return setStatus(SAVE_FAILED);
  $('[data-storage-notice]').hidden = true;
  resultId = null;
  resetForm('mobile');
  render();
  setStatus(`${after}개 항목을 복원했습니다.`);
}

function currentShareText(): string {
  return shareText(countThisMonth(data.items, todayKST()), app.dataset.siteUrl ?? '');
}

async function copyShareText(): Promise<void> {
  const text = currentShareText();
  try {
    await navigator.clipboard.writeText(text);
    setStatus('공유 문구를 복사했습니다.');
  } catch {
    // 클립보드를 막는 브라우저에서는 문구를 선택해 두어 직접 복사하게 한다.
    window.getSelection()?.selectAllChildren($('[data-share-preview]'));
    setStatus('자동으로 복사하지 못했습니다. 선택된 문구를 길게 눌러 복사해 주세요.');
  }
}

// ---------- 시작 ----------

form.addEventListener('submit', submit);
form.addEventListener('change', (e) => {
  const target = e.target as HTMLInputElement;
  if (target.name === 'kind') {
    applyKindLabels();
    applyDefaultFee();
  }
  if (target.name === 'currentFee' || target.name === 'afterFee') {
    const fee = parseFee(target.value);
    if (fee !== undefined && target.value !== autoFilledFee) target.value = feeText(fee);
  }
});
$('[data-cancel]').addEventListener('click', () => resetForm(selectedKind()));

for (const button of document.querySelectorAll<HTMLElement>('[data-pick]')) {
  button.addEventListener('click', () => {
    if (!isLeakKind(button.dataset.pick)) return;
    resetForm(button.dataset.pick);
    $('#register').scrollIntoView();
    input('name').focus({ preventScroll: true });
  });
}

for (const button of icsButtons) {
  button.addEventListener('click', () => {
    download('money-leak-calendar.ics', buildIcs(data.items, nowIso()), 'text/calendar');
    setStatus('일정 파일을 만들었습니다. 파일을 열어 캘린더에 추가해야 일정이 등록됩니다.');
  });
}
$('[data-export-json]').addEventListener('click', () => {
  download(`money-leak-calendar-backup-${todayKST()}.json`, toBackup(data, nowIso()), 'application/json');
  setStatus('백업 파일을 만들었습니다. 서비스명과 요금이 들어 있으니 안전한 곳에 보관하세요.');
});
const fileInput = $<HTMLInputElement>('[data-import-file]');
$('[data-import-json]').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  fileInput.value = ''; // 같은 파일을 다시 골라도 change 가 오게 한다
  if (file) void importBackup(file);
});
$('[data-share]').addEventListener('click', () => void copyShareText());

window.addEventListener('storage', (e) => {
  if (e.key !== STORAGE_KEY && e.key !== null) return;
  data = loadStore(kv).data;
  render();
});

const loaded = loadStore(kv);
data = loaded.data;
showStorageNotice(loaded);
// 뒤로 가기로 돌아왔을 때 브라우저가 되살린 입력값과 안내 문구를 맞춘다.
applyKindLabels();
render();
