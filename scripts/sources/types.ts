import type { Audience, BenefitType, Period, Region, Source } from '../../src/lib/schema';

/** 원천 텍스트 섹션. AI 가공의 입력이자, AI 미가공 시 "원문 기반 최소 요약"의 재료. */
export interface RawSections {
  target: string; // 지원 대상/자격
  support: string; // 지원 내용
  exclusions: string; // 제외 대상
  documents: string; // 구비 서류
  howTo: string; // 신청 방법
}

export const EMPTY_SECTIONS: RawSections = { target: '', support: '', exclusions: '', documents: '', howTo: '' };

/** 소스 어댑터가 정규화해서 내놓는 초안 (AI 가공 전, 파이프라인 메타 전). */
export interface GrantDraft {
  source: Source;
  sourceId: string;
  sourceUrl: string | null;
  applyUrl: string | null;
  title: string;
  agency: string;
  audiences: Audience[];
  regions: Region[];
  regionDetail: string | null;
  benefitTypes: BenefitType[];
  benefit: { headline: string; amountText: string | null };
  period: Period;
  sections: RawSections;
  isSample: boolean;
}

export interface AdapterContext {
  today: string;
  env: Record<string, string | undefined>;
}

export interface FetchResult<Raw> {
  items: Raw[];
  apiCalls: number;
  /**
   * 수집 상한(페이지 상한·응답 잘림)에 닿아 전체 목록을 받지 못한 실행.
   * 이번에 안 보인 공고를 "원천에서 사라졌다"고 단정할 수 없으므로 미수신(missCount) 집계에서 뺀다.
   */
  truncated?: boolean;
}

export interface SourceAdapter<Raw = unknown> {
  id: string;
  /** 이 어댑터가 책임지는 grant.source 값들 (미수신 판정 범위). */
  sources: Source[];
  /** 키 게이트: 사용 불가면 사유를 돌려주고 실행은 건너뛴다(실패 아님). */
  gate(env: Record<string, string | undefined>): { enabled: true } | { enabled: false; reason: string };
  fetchList(ctx: AdapterContext): Promise<FetchResult<Raw>>;
  toDraft(raw: Raw, ctx: AdapterContext): GrantDraft | null;
  /** (선택) AI 가공 대상으로 뽑힌 항목에 한해 상세 API 로 보강 텍스트를 가져온다. */
  fetchDetail?(draft: GrantDraft, ctx: AdapterContext): Promise<{ sections: Partial<RawSections>; apiCalls: number } | null>;
}

// ---------- 공용 HTTP 유틸 ----------

export class HttpError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

/**
 * 오류 응답 본문에서 "왜 403인지"만 뽑아낸다 (키 값은 지운다).
 * data.go.kr 은 {"OpenAPI_ServiceResponse":{"cmmMsgHeader":{"errMsg":"SERVICE_KEY_IS_NOT_REGISTERED_ERROR", …}}} 를 준다.
 */
export function describeErrorBody(text: string): string {
  const redacted = text.replace(/serviceKey=[^&\s"']+/gi, 'serviceKey=***').replace(/\s+/g, ' ').trim();
  try {
    const j = JSON.parse(text) as {
      OpenAPI_ServiceResponse?: { cmmMsgHeader?: { errMsg?: string; returnReasonCode?: string } };
    };
    const h = j.OpenAPI_ServiceResponse?.cmmMsgHeader;
    if (h?.errMsg) return [h.errMsg, h.returnReasonCode && `code ${h.returnReasonCode}`].filter(Boolean).join(' ');
  } catch {
    // JSON 이 아니면 본문 앞부분을 그대로 남긴다
  }
  return redacted.slice(0, 160);
}

export async function fetchJson<T>(
  url: string,
  init: RequestInit & { timeoutMs?: number; retries?: number } = {},
): Promise<T> {
  const { timeoutMs = 30_000, retries = 2, ...rest } = init;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { ...rest, signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) {
        // 쿼리스트링(키 포함)이 로그에 남지 않도록 경로만 기록하고, 본문은 원인 코드만 남긴다
        const safe = url.split('?')[0];
        const detail = describeErrorBody(await res.text().catch(() => ''));
        const err = new HttpError(`HTTP ${res.status} ${safe}${detail ? ` (${detail})` : ''}`, res.status);
        if (res.status >= 500 || res.status === 429) throw err;
        throw Object.assign(err, { noRetry: true });
      }
      return (await res.json()) as T;
    } catch (e) {
      lastErr = e;
      if ((e as { noRetry?: boolean }).noRetry) break;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/** 엣지케이스 #14: Encoding 키가 들어오면 Decoding 키로 되돌린다. 로그에는 키 값을 남기지 않는다. */
export function normalizeServiceKey(key: string, log: (m: string) => void = console.warn): string {
  if (/%[0-9A-Fa-f]{2}/.test(key)) {
    log('[key] 공공데이터포털 Encoding 키로 보입니다. Decoding 키 사용을 권장합니다 (자동 디코딩함).');
    try {
      return decodeURIComponent(key);
    } catch {
      return key;
    }
  }
  return key;
}
