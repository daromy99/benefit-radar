// localStorage 저장과 JSON 백업/복원. 전부 브라우저 안에서만 동작한다.
//
// 원칙: 검증을 통과한 데이터만 저장소에 쓴다. 백업 파일은 한 항목이라도 잘못되면 통째로 거부하고
// 기존 데이터를 건드리지 않는다.
import { LIMITS, isFee, isItemDate, isItemStatus, isLeakKind, type Draft } from './validate';
import { SCHEMA_VERSION, emptyStore, type HoldItem, type ItemStatus, type MoneyItem, type StoreData } from './types';

export const STORAGE_KEY = 'money-leak-calendar';
/** 읽을 수 없는 데이터를 발견했을 때 원본을 옮겨 두는 키. 새로 저장해도 덮어쓰지 않는다. */
export const DAMAGED_KEY = `${STORAGE_KEY}:damaged`;
export const BACKUP_APP = 'money-leak-calendar';
export const MAX_BACKUP_BYTES = 1024 * 1024;

export type KeyValue = Pick<Storage, 'getItem' | 'setItem'>;
export type ParseResult = { ok: true; data: StoreData } | { ok: false; error: string };

// ---------- 검증 ----------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isText(v: unknown, max: number): v is string {
  return typeof v === 'string' && v.length <= max;
}

function isIsoTime(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(v) && !Number.isNaN(Date.parse(v));
}

function parseBase(v: Record<string, unknown>) {
  const { id, name, memo, createdAt, updatedAt } = v;
  // id 는 .ics UID 에도 쓰이므로 안전한 문자만 받는다.
  if (typeof id !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(id)) return null;
  if (!isText(name, LIMITS.name) || !name.trim() || !isText(memo, LIMITS.memo)) return null;
  if (!isIsoTime(createdAt) || !isIsoTime(updatedAt)) return null;
  return { id, name, memo, createdAt, updatedAt };
}

function parseMoney(v: unknown): MoneyItem | null {
  if (!isRecord(v) || v.type !== 'money') return null;
  const base = parseBase(v);
  // 상태가 생기기 전에 저장한 항목은 ‘확인 전’ 으로 읽는다.
  const { kind, endDate, currentFee, afterFee, status = 'pending' } = v;
  if (!base || !isLeakKind(kind) || !isItemDate(endDate) || !isFee(currentFee) || !isFee(afterFee) || !isItemStatus(status)) return null;
  return { type: 'money', ...base, kind, endDate, currentFee, afterFee, status };
}

function parseHold(v: unknown): HoldItem | null {
  if (!isRecord(v) || v.type !== 'hold') return null;
  const base = parseBase(v);
  const { price, decideOn } = v;
  if (!base || !isFee(price) || !isItemDate(decideOn)) return null;
  return { type: 'hold', ...base, price, decideOn };
}

function parseAll<T extends { id: string }>(v: unknown, parse: (x: unknown) => T | null): T[] | null {
  if (!Array.isArray(v) || v.length > LIMITS.items) return null;
  const out: T[] = [];
  const ids = new Set<string>();
  for (const raw of v) {
    const item = parse(raw);
    if (!item || ids.has(item.id)) return null;
    ids.add(item.id);
    out.push(item);
  }
  return out;
}

function parseStore(v: unknown): ParseResult {
  if (!isRecord(v)) return { ok: false, error: '새는돈 캘린더 데이터가 아닙니다.' };
  if (typeof v.schemaVersion === 'number' && v.schemaVersion > SCHEMA_VERSION) {
    return { ok: false, error: '더 새로운 버전에서 만든 데이터입니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.' };
  }
  if (v.schemaVersion !== SCHEMA_VERSION) return { ok: false, error: '지원하지 않는 형식입니다.' };
  const items = parseAll(v.items, parseMoney);
  // 이 버전의 저장소는 holds 를 항상 쓰지만, 없던 파일도 받아 준다.
  const holds = v.holds === undefined ? [] : parseAll(v.holds, parseHold);
  if (!items || !holds) return { ok: false, error: '항목 일부가 손상되었거나 형식이 다릅니다.' };
  return { ok: true, data: { schemaVersion: SCHEMA_VERSION, items, holds } };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// ---------- 저장소 ----------

export type LoadResult =
  | { status: 'ok'; data: StoreData }
  /** 저장된 값을 읽을 수 없음. 원본은 DAMAGED_KEY 로 옮겨 두었다. */
  | { status: 'damaged'; data: StoreData; raw: string }
  /** localStorage 자체를 쓸 수 없음 (시크릿 모드·차단 설정 등) */
  | { status: 'unavailable'; data: StoreData };

export function loadStore(kv: KeyValue): LoadResult {
  let raw: string | null;
  try {
    raw = kv.getItem(STORAGE_KEY);
  } catch {
    return { status: 'unavailable', data: emptyStore() };
  }
  if (raw === null) return { status: 'ok', data: emptyStore() };
  const parsed = parseStore(parseJson(raw));
  if (parsed.ok) return { status: 'ok', data: parsed.data };
  try {
    kv.setItem(DAMAGED_KEY, raw);
  } catch {
    // 원본은 STORAGE_KEY 에 그대로 있고, 화면에서 내려받을 수 있다.
  }
  return { status: 'damaged', data: emptyStore(), raw };
}

/** 저장에 실패하면 false. 화면은 이때 '저장됨' 이라고 말하면 안 된다. */
export function saveStore(kv: KeyValue, data: StoreData): boolean {
  try {
    kv.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

// ---------- 변경 (순수 함수) ----------

export function addItem(data: StoreData, draft: Draft, id: string, nowIso: string): StoreData {
  const item: MoneyItem = { type: 'money', id, ...draft, status: 'pending', createdAt: nowIso, updatedAt: nowIso };
  return { ...data, items: [...data.items, item] };
}

/** 날짜가 바뀌면 새로 확인할 만료일이므로 상태를 ‘확인 전’ 으로 되돌린다. */
export function updateItem(data: StoreData, id: string, draft: Draft, nowIso: string): StoreData {
  return {
    ...data,
    items: data.items.map((it) =>
      it.id === id ? { ...it, ...draft, status: it.endDate === draft.endDate ? it.status : 'pending', updatedAt: nowIso } : it,
    ),
  };
}

export function setItemStatus(data: StoreData, id: string, status: ItemStatus, nowIso: string): StoreData {
  return { ...data, items: data.items.map((it) => (it.id === id ? { ...it, status, updatedAt: nowIso } : it)) };
}

export function removeItem(data: StoreData, id: string): StoreData {
  return { ...data, items: data.items.filter((it) => it.id !== id) };
}

// ---------- 백업 / 복원 ----------

export function toBackup(data: StoreData, nowIso: string, indent = 2): string {
  return JSON.stringify({ app: BACKUP_APP, exportedAt: nowIso, ...data }, null, indent);
}

export function parseBackup(text: string): ParseResult {
  if (text.length > MAX_BACKUP_BYTES) return { ok: false, error: '파일이 너무 큽니다.' };
  const v = parseJson(text.replace(/^\uFEFF/, ''));
  if (v === undefined) return { ok: false, error: 'JSON 파일이 아니거나 내용이 잘렸습니다.' };
  if (!isRecord(v) || v.app !== BACKUP_APP) return { ok: false, error: '새는돈 캘린더 백업 파일이 아닙니다.' };
  return parseStore(v);
}
