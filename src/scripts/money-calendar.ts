// 메인 화면 동작. 서버 요청은 한 건도 하지 않는다 — 읽고 쓰는 곳은 localStorage 뿐이다.
// 이용자가 적은 글자는 항상 textContent 로만 넣는다.
import { addMonths, todayKST } from '../lib/date';
import { BACKUP_LABEL, BACKUP_META_KEY, backupState, dataVersion, decodeBackup, encodeBackup, loadBackupMeta, saveBackupMeta } from '../lib/money/backup';
import { buildIcs, eventsFor, googleCalendarUrl } from '../lib/money/calendar';
import { chicken, estimate, formula, summarize, won } from '../lib/money/calc';
import { dday, dueSoon } from '../lib/money/dashboard';
import { isInAppBrowser } from '../lib/money/inapp';
import { countThisMonth, shareText } from '../lib/money/share';
import {
  MAX_BACKUP_BYTES,
  addItem,
  loadStore,
  parseBackup,
  removeItem,
  saveStore,
  setItemStatus,
  toBackup,
  updateItem,
  STORAGE_KEY,
  type KeyValue,
  type LoadResult,
  type ParseResult,
} from '../lib/money/store';
import { TEMPLATES } from '../lib/money/templates';
import { STATUS_LABEL, type ItemStatus, type LeakKind, type MoneyItem, type StoreData } from '../lib/money/types';
import { LIMITS, isItemStatus, isLeakKind, parseFee, validateDraft, type Draft, type DraftInput, type FieldErrors } from '../lib/money/validate';
import { initCompare } from './compare';
import { $, clone, feeText, setText } from './dom';
import { initSms } from './sms';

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

const inApp = isInAppBrowser(navigator.userAgent);
$('[data-inapp]').hidden = !inApp;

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
  $('[data-dday]', el).textContent = item.endDate.slice(0, 4) === today.slice(0, 4) ? dday(item.endDate, today) : `${item.endDate.slice(0, 4)}년 · ${dday(item.endDate, today)}`;
  $('[data-name]', el).textContent = item.name;

  if (!e) {
    badge.textContent = '요금 확인 필요';
    badge.dataset.tone = 'check';
  } else if (e.annualExtra > 0) {
    badge.textContent = `종료 후 12개월간 +${won(e.annualExtra)}`;
    // 이미 바꾸거나 해지했다면 더 낼 돈이 아니므로 강조하지 않는다.
    if (item.status === 'pending') badge.dataset.tone = 'leak';
  } else {
    badge.textContent = '예상 추가 부담 없음';
  }
  $('[data-formula]', el).textContent = e ? (formula(item) ?? '') : missingFee(item);
  $('[data-memo]', el).textContent = item.memo;
  renderEvents($('[data-events]', el), item, today);

  $('[data-status-group]', el).setAttribute('aria-label', `${item.name} 처리 상태`);
  for (const button of el.querySelectorAll<HTMLElement>('[data-status-value]')) {
    const status = button.dataset.statusValue;
    button.setAttribute('aria-pressed', String(status === item.status));
    button.addEventListener('click', () => {
      if (isItemStatus(status)) changeStatus(item, status);
    });
  }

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
  return `${missing.join(', ')}을 확인해 채우면 예상 추가 부담을 계산합니다.`;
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
  setText($('[data-result-chicken]'), e && chicken(e.annualExtra));
  $('[data-result-formula]').textContent = formula(item) ?? '';
  const message = $('[data-result-message]');
  message.textContent = !e ? `요금 확인 필요: ${missingFee(item)}` : '종료 후 요금이 같거나 내려가서 예상 추가 부담이 없습니다.';
  message.hidden = e !== null && e.annualExtra > 0;
  const events = $('[data-result-events]');
  renderEvents(events, item, today);
  // 캘린더에 실제로 들어갔는지는 알 수 없으므로 언제나 ‘미등록’ 이다.
  for (const mark of events.querySelectorAll<HTMLElement>('[data-unregistered]')) mark.hidden = false;
}

const SOON_MAX = 5;

function renderSoon(today: string): void {
  const soon = dueSoon(data.items, today);
  const sum = summarize(soon);
  const pending = soon.filter((it) => it.status === 'pending').length;
  $('[data-soon]').hidden = soon.length === 0;
  $('[data-soon-count]').textContent = `${soon.length}건`;
  $('[data-soon-summary]').textContent =
    pending === 0 ? '모두 처리했습니다.' : `확인 전 ${pending}건${sum.annualExtra > 0 ? ` · 그대로 두면 종료 후 12개월간 +${won(sum.annualExtra)}` : ''}`;
  $('[data-soon-list]').replaceChildren(
    ...soon.slice(0, SOON_MAX).map((item) => {
      const row = clone('#tpl-soon');
      const badge = $('[data-dday]', row);
      badge.textContent = dday(item.endDate, today);
      if (item.status === 'pending') badge.dataset.tone = 'leak';
      $('[data-name]', row).textContent = item.name;
      $('[data-info]', row).textContent = `${TEMPLATES[item.kind].label} · ${STATUS_LABEL[item.status]}`;
      const open = $('[data-open]', row);
      open.setAttribute('aria-label', `${item.name} 보기`);
      open.addEventListener('click', (e) => {
        e.preventDefault();
        const card = document.querySelector<HTMLElement>(`[data-list] [data-id="${item.id}"]`);
        card?.scrollIntoView({ block: 'center' });
        card?.focus({ preventScroll: true });
      });
      return row;
    }),
  );
  setText($('[data-soon-more]'), soon.length > SOON_MAX ? `외 ${soon.length - SOON_MAX}건은 아래 ‘내 고정비’에서 볼 수 있습니다.` : '');
}

function renderBackupState(): void {
  const state = backupState(data, loadBackupMeta(kv));
  for (const badge of document.querySelectorAll<HTMLElement>('[data-backup-badge]')) {
    setText(badge, BACKUP_LABEL[state]);
    if (state === 'fresh') delete badge.dataset.tone;
    else badge.dataset.tone = 'check';
  }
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
  setText($('[data-sum-chicken]'), chicken(sum.annualExtra));
  $('[data-list]').replaceChildren(...sorted(items, today).map((it) => renderItem(it, today)));

  for (const button of icsButtons) button.disabled = !has;
  $<HTMLButtonElement>('[data-export-json]').disabled = !has && data.holds.length === 0;
  $<HTMLButtonElement>('[data-share]').disabled = !has;
  $<HTMLButtonElement>('[data-share-native]').disabled = !has;
  $('[data-share-preview]').textContent = has ? currentShareText() : '항목을 등록하면 공유할 문구가 여기에 나타납니다.';
  renderSoon(today);
  renderBackupState();
  void refreshCode();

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
  $('[data-date-help]').textContent = t.dateHelp;
  for (const list of document.querySelectorAll<HTMLElement>('[data-where]')) list.hidden = list.dataset.where !== selectedKind();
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
  $('[data-form-title]').textContent = item ? `‘${item.name}’ 수정하기` : '만료일 등록하기';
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
  setText($('[data-date-guess]'), '');
  setEditing(null);
}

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

  const error = persist(editingId ?? newId(), checked.draft);
  if (error) showFormError(error);
}

/** 저장하고 결과를 보여 준다. 실패하면 오류 문구를 돌려준다. */
function persist(id: string, draft: Draft): string | null {
  const current = loadStore(kv).data;
  // 다른 탭에서 지운 항목을 수정하던 중이면 새 항목으로 저장한다.
  const exists = current.items.some((it) => it.id === id);
  if (!exists && current.items.length >= LIMITS.items) {
    return `항목은 ${LIMITS.items}개까지 저장할 수 있습니다.`;
  }
  const moved = current.items.some((it) => it.id === id && it.endDate !== draft.endDate);
  if (!commit((d) => (exists ? updateItem(d, id, draft, nowIso()) : addItem(d, draft, id, nowIso())))) return SAVE_FAILED;

  $('[data-storage-notice]').hidden = true;
  resetForm(draft.kind);
  resultId = id;
  render();
  $('[data-result-moved]').hidden = !moved;
  setStatus('');
  result.scrollIntoView({ block: 'nearest' });
  result.focus({ preventScroll: true });
  return null;
}

function changeStatus(item: MoneyItem, status: ItemStatus): void {
  if (status === item.status) return;
  if (!commit((d) => setItemStatus(d, item.id, status, nowIso()))) return setStatus(SAVE_FAILED);
  render();
  // 목록을 다시 그렸으므로 누르던 버튼으로 초점을 되돌린다.
  document.querySelector<HTMLElement>(`[data-list] [data-id="${item.id}"] [data-status-value="${status}"]`)?.focus({ preventScroll: true });
  setStatus(`‘${item.name}’ 상태를 ‘${STATUS_LABEL[status]}’로 바꿨습니다.`);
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
  restore(parseBackup(text));
}

/** 검증을 통과한 백업으로 바꾼다. 거부·취소·실패하면 기존 데이터는 그대로다. */
function restore(parsed: ParseResult): boolean {
  if (!parsed.ok) {
    setStatus(`복원하지 않았습니다. ${parsed.error} 지금 저장된 항목은 그대로입니다.`);
    return false;
  }

  const before = loadStore(kv).data.items.length;
  const after = parsed.data.items.length;
  if (before > 0 && !window.confirm(`지금 저장된 ${before}개 항목을 백업의 ${after}개 항목으로 바꿀까요?\n지금 항목은 사라집니다.`)) {
    setStatus('복원을 취소했습니다.');
    return false;
  }
  if (!commit(() => parsed.data)) {
    setStatus(SAVE_FAILED);
    return false;
  }
  markBackedUp(dataVersion(data)); // 방금 읽은 백업을 이용자가 갖고 있다
  $('[data-storage-notice]').hidden = true;
  resultId = null;
  resetForm('mobile');
  render();
  setStatus(`${after}개 항목을 복원했습니다.`);
  return true;
}

function markBackedUp(version: string): void {
  saveBackupMeta(kv, { version, at: nowIso() });
  renderBackupState();
}

const codeOut = $<HTMLTextAreaElement>('[data-code-out]');
const codeCopy = $<HTMLButtonElement>('[data-code-copy]');
/** 화면에 있는 코드가 담고 있는 데이터 버전 */
let codeVersion = '';

/** 압축은 비동기라, 누르는 순간 바로 복사할 수 있게 미리 만들어 둔다 (Safari 는 기다렸다 복사하면 막는다). */
async function refreshCode(): Promise<void> {
  const source = data;
  const version = dataVersion(source);
  if (version === codeVersion) {
    codeCopy.disabled = !codeOut.value;
    return;
  }
  codeCopy.disabled = true;
  const code = source.items.length + source.holds.length > 0 ? await encodeBackup(source, nowIso()).catch(() => '') : '';
  if (source !== data) return; // 그사이 데이터가 바뀌었으면 다음 호출이 만든다
  codeOut.value = code;
  codeVersion = version;
  codeCopy.disabled = !code;
}

async function copyCode(): Promise<void> {
  const version = codeVersion;
  try {
    await navigator.clipboard.writeText(codeOut.value);
    markBackedUp(version);
    setStatus('백업 코드를 복사했습니다. 메모 앱처럼 나만 보는 곳에 붙여넣어 보관하세요.');
  } catch {
    codeOut.focus();
    codeOut.select();
    setStatus('자동으로 복사하지 못했습니다. 선택된 코드를 직접 복사해 주세요.');
  }
}

async function restoreFromCode(): Promise<void> {
  const field = $<HTMLTextAreaElement>('[data-code-in]');
  const parsed = await decodeBackup(field.value);
  setText($('[data-code-error]'), parsed.ok ? '' : `${parsed.error} 지금 저장된 항목은 그대로입니다.`);
  if (parsed.ok && restore(parsed)) field.value = '';
}

function currentShareText(): string {
  return shareText(countThisMonth(data.items, todayKST()), app.dataset.siteUrl ?? '');
}

/** 공유 시트를 닫은 것은 오류가 아니다. 열지 못했을 때만 복사로 대신한다. */
async function shareNative(): Promise<void> {
  try {
    await navigator.share({ text: currentShareText() });
  } catch (e) {
    if (!(e instanceof DOMException && e.name === 'AbortError')) await copyShareText();
  }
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
  // 앱 안의 브라우저는 내려받기를 조용히 막기도 해서 백업됐다고 표시하지 않는다.
  if (inApp) return setStatus('파일이 저장되지 않았다면 ‘백업 코드 복사’를 이용하거나 Safari·Chrome에서 열어 주세요.');
  markBackedUp(dataVersion(data));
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
const shareButton = $('[data-share-native]');
shareButton.hidden = typeof navigator.share !== 'function';
shareButton.addEventListener('click', () => void shareNative());
codeCopy.addEventListener('click', () => void copyCode());
$('[data-code-restore]').addEventListener('click', () => void restoreFromCode());

window.addEventListener('storage', (e) => {
  if (e.key !== STORAGE_KEY && e.key !== BACKUP_META_KEY && e.key !== null) return;
  data = loadStore(kv).data;
  render();
});

// 비교기에는 정확한 만료일이 없으므로 남은 개월로 추정한 날짜를 넣고, 고쳐 달라고 알린다.
initCompare(({ months, currentFee }) => {
  resetForm('internet');
  input('endDate').value = addMonths(todayKST(), months);
  input('currentFee').value = feeText(currentFee);
  setText($('[data-date-guess]'), `남은 약정 ${months}개월로 추정한 날짜입니다. 실제 만료일로 고친 뒤 저장해 주세요.`);
  $('#register').scrollIntoView();
  input('name').focus({ preventScroll: true });
});
initSms(todayKST, (draft) => persist(newId(), draft));

const loaded = loadStore(kv);
data = loaded.data;
showStorageNotice(loaded);
// 뒤로 가기로 돌아왔을 때 브라우저가 되살린 입력값과 안내 문구를 맞춘다.
applyKindLabels();
render();
