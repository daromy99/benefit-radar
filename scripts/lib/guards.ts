// 파이프라인·빌드 안전장치. 의존성 없는 순수 함수만 둔다 (astro.config.mjs 에서도 import 함).

// ---------- 드롭 가드 (엣지케이스 #4) ----------

export interface DropGuardResult {
  ok: boolean;
  before: number;
  after: number;
  dropRatio: number;
  threshold: number;
}

/**
 * 활성 건수가 이전 대비 threshold(기본 30%) 를 "초과"해 줄면 실패.
 * 표본이 너무 작을 때(before < minBefore)는 통과.
 */
export function checkDropGuard(before: number, after: number, threshold = 0.3, minBefore = 10): DropGuardResult {
  const dropRatio = before > 0 ? Math.max(0, (before - after) / before) : 0;
  const ok = before < minBefore || dropRatio <= threshold;
  return { ok, before, after, dropRatio, threshold };
}

// ---------- URL 화이트리스트 (엣지케이스 #17) ----------

const OFFICIAL_SUFFIXES = ['.go.kr', '.or.kr'];
const OFFICIAL_HOSTS = ['go.kr', 'or.kr'];
const SAMPLE_HOSTS = ['example.com'];

function hostMatches(host: string, suffixes: string[], exact: string[]): boolean {
  return exact.includes(host) || suffixes.some((s) => host.endsWith(s));
}

/** https 이면서 공식 도메인(*.go.kr, *.or.kr — bizinfo.go.kr, k-startup.go.kr 포함)인지. isSample 이면 example.com 허용. */
export function isOfficialUrl(url: string | null | undefined, opts: { isSample?: boolean } = {}): boolean {
  if (!url) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  if (hostMatches(host, OFFICIAL_SUFFIXES, OFFICIAL_HOSTS)) return true;
  if (opts.isSample && (SAMPLE_HOSTS.includes(host) || host.endsWith('.example.com'))) return true;
  return false;
}

/** 화이트리스트를 통과한 URL 만 반환, 아니면 null. */
export function sanitizeUrl(url: string | null | undefined, opts: { isSample?: boolean } = {}): string | null {
  return isOfficialUrl(url, opts) ? (url as string) : null;
}

/** 소스별 공식 홈(상세 URL 이 불량일 때 대체). */
export function fallbackSourceUrl(source: string): string {
  switch (source) {
    case 'gov24':
      return 'https://www.gov.kr/portal/main';
    case 'bizinfo':
      return 'https://www.bizinfo.go.kr/';
    case 'kstartup':
      return 'https://www.k-startup.go.kr/';
    default:
      return 'https://www.example.com/sample/';
  }
}

// ---------- 샘플 → 프로덕션 가드 (엣지케이스 #9) ----------

export class SampleInProductionError extends Error {}

export function assertNoSampleInProduction(
  grants: Array<{ id?: string; isSample?: boolean }>,
  siteEnv: string | undefined,
): void {
  if (siteEnv !== 'production') return;
  const samples = grants.filter((g) => g.isSample);
  if (samples.length) {
    throw new SampleInProductionError(
      `[혜택레이더] SITE_ENV=production 빌드에 샘플 데이터 ${samples.length}건(isSample: true)이 포함되어 있어 빌드를 중단합니다. ` +
        `샘플 파일을 제거하거나 실데이터 동기화(npm run sync -- --source=real)를 먼저 실행하세요.`,
    );
  }
}
