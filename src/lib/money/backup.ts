// 압축 백업 코드와 ‘마지막으로 백업한 뒤 바뀌었는지’ 표시.
// 코드는 암호화가 아니다 — 가진 사람은 누구나 내용을 읽을 수 있으므로 화면에서 반드시 알린다.
import { MAX_BACKUP_BYTES, STORAGE_KEY, parseBackup, toBackup, type KeyValue, type ParseResult } from './store';
import type { StoreData } from './types';

/** 53비트 문자열 해시(cyrb53). 손상·변경을 알아내는 용도일 뿐 보안 서명이 아니다. */
export function hash(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

// ---------- 백업 코드: MLC1.<방식>.<해시>.<base64url> ----------

const PREFIX = 'MLC1';
const DAMAGED = '백업 코드가 아니거나 일부가 잘렸습니다.';

async function pump(bytes: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([bytes]).stream().pipeThrough(through).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    // 아주 작은 코드가 거대한 내용으로 풀리는 경우를 막는다.
    if (size > MAX_BACKUP_BYTES * 2) {
      await reader.cancel();
      throw new Error('too large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
}

export async function encodeBackup(data: StoreData, nowIso: string): Promise<string> {
  const json = toBackup(data, nowIso, 0);
  const bytes = new TextEncoder().encode(json);
  // 압축 기능이 없는 옛 브라우저에서는 압축하지 않은 코드(j)를 만든다.
  const packed = typeof CompressionStream === 'undefined' ? null : await pump(bytes, new CompressionStream('deflate-raw'));
  const body = toBase64Url(packed ?? bytes);
  return [PREFIX, packed ? 'd' : 'j', hash(body), body].join('.');
}

/** 어디든 어긋나면 통째로 거부한다. 저장소는 건드리지 않는다 — 쓰는 일은 호출한 쪽이 성공했을 때만 한다. */
export async function decodeBackup(code: string): Promise<ParseResult> {
  // 메신저가 끼워 넣은 줄바꿈·공백은 괜찮다.
  const clean = code.replace(/[\s\u200b-\u200d\u2060\ufeff]/g, '');
  if (!clean) return { ok: false, error: '백업 코드를 붙여넣어 주세요.' };
  if (clean.length > MAX_BACKUP_BYTES * 2) return { ok: false, error: '백업 코드가 너무 깁니다.' };
  const m = /^MLC1\.([dj])\.([0-9a-z]+)\.([A-Za-z0-9_-]+)$/.exec(clean);
  if (!m) return { ok: false, error: DAMAGED };
  if (hash(m[3]!) !== m[2]) return { ok: false, error: '백업 코드가 손상되었거나 일부가 바뀌었습니다.' };
  if (m[1] === 'd' && typeof DecompressionStream === 'undefined') {
    return { ok: false, error: '이 브라우저는 압축 코드를 읽지 못합니다. 최신 브라우저나 JSON 파일 복원을 이용해 주세요.' };
  }
  try {
    const bytes = fromBase64Url(m[3]!);
    const json = m[1] === 'd' ? await pump(bytes, new DecompressionStream('deflate-raw')) : bytes;
    return parseBackup(new TextDecoder('utf-8', { fatal: true }).decode(json));
  } catch {
    return { ok: false, error: DAMAGED };
  }
}

// ---------- 백업 상태 ----------

/** 저장 데이터와 따로 둔다. 기존 저장 형식(schemaVersion 1)을 바꾸지 않기 위해서다. */
export const BACKUP_META_KEY = `${STORAGE_KEY}:backup`;

export interface BackupMeta {
  /** 백업한 시점의 데이터 버전 */
  version: string;
  /** ISO8601 (UTC) */
  at: string;
}

/** 데이터 내용으로 만든 버전. 속성 순서가 달라도 같은 내용이면 같다. */
export function dataVersion({ items, holds }: StoreData): string {
  const keys = [...new Set([...items, ...holds].flatMap((it) => Object.keys(it)))].sort();
  return hash(`${JSON.stringify(items, keys)}|${JSON.stringify(holds, keys)}`);
}

export function loadBackupMeta(kv: KeyValue): BackupMeta | null {
  try {
    const v = JSON.parse(kv.getItem(BACKUP_META_KEY) ?? 'null') as Partial<BackupMeta> | null;
    return typeof v?.version === 'string' && typeof v.at === 'string' && !Number.isNaN(Date.parse(v.at)) ? { version: v.version, at: v.at } : null;
  } catch {
    return null;
  }
}

export function saveBackupMeta(kv: KeyValue, meta: BackupMeta): void {
  try {
    kv.setItem(BACKUP_META_KEY, JSON.stringify(meta));
  } catch {
    // 못 쓰면 ‘미백업’ 으로 남는다 — 백업됐다고 잘못 말하는 것보다 안전하다.
  }
}

export type BackupState = 'empty' | 'none' | 'stale' | 'fresh';
export const BACKUP_LABEL: Record<BackupState, string> = { empty: '', none: '미백업', stale: '수정 후 백업 필요', fresh: '백업됨' };

export function backupState(data: StoreData, meta: BackupMeta | null): BackupState {
  if (data.items.length + data.holds.length === 0) return 'empty';
  if (!meta) return 'none';
  return meta.version === dataVersion(data) ? 'fresh' : 'stale';
}
