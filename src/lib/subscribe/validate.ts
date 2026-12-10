import { REGIONS } from '../constants';
import { ANY, parseAudiences, parseBenefitTypes } from './selection';

export { ANY };
export const MAX_EMAIL_LEN = 254;

/** 소문자·trim 정규화. 유효하지 않으면 null. */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const e = raw.trim().toLowerCase();
  if (e.length < 6 || e.length > MAX_EMAIL_LEN) return null;
  // 제어문자·공백·헤더 인젝션 문자 차단 + 단순 형식 검사
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(e)) return null;
  if (e.split('@')[0].length > 64 || e.includes('..')) return null;
  return e;
}

export function parseRegion(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return ANY;
  return typeof raw === 'string' && (raw === ANY || (REGIONS as readonly string[]).includes(raw)) ? raw : null;
}

/** 대상: 배열·쉼표 문자열·'전체' 모두 허용 → '전체' 또는 'worker,parent' 형태로 정규화. */
export function parseTarget(raw: unknown): string | null {
  return parseAudiences(raw);
}

/** 혜택 유형: 배열·쉼표 문자열·'전체' 모두 허용 → '전체' 또는 'cash,housing' 형태로 정규화. */
export function parseBenefits(raw: unknown): string | null {
  return parseBenefitTypes(raw);
}

export function isToken(v: unknown): v is string {
  return typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
}

export function newToken(): string {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, '0')).join('');
}

export function maskEmail(e: string): string {
  const [u, d] = e.split('@');
  return `${u.slice(0, 1)}***@${d ?? ''}`;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
