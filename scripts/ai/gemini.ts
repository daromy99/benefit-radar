import { buildUserPrompt, SYSTEM_PROMPT } from './prompt';
import type { AiInput, AiProvider } from './provider';
import { HttpError } from '../sources/types';

interface GeminiResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }>;
  promptFeedback?: { blockReason?: string };
}

/** 재시도를 모두 소진한 429 (호출 한도 초과). 오케스트레이터가 일반 실패와 구분하는 데 쓴다. */
export class RateLimitError extends HttpError {
  constructor(message: string) {
    super(message, 429);
    this.name = 'RateLimitError';
  }
}

export const DEFAULT_RPM = 15;
export const MAX_RETRIES = 3;
export const MAX_WAIT_MS = 60_000;

/** GEMINI_RPM → 호출 간 최소 간격(ms). 유효하지 않거나 ≤0 이면 기본(15 RPM = 4000ms). */
export function throttleIntervalMs(rpmRaw?: string | number): number {
  const rpm = Number(rpmRaw);
  const valid = Number.isFinite(rpm) && rpm > 0 ? rpm : DEFAULT_RPM;
  return Math.ceil(60_000 / valid);
}

/** Gemini 오류 JSON 의 error.details[].retryDelay ("27s", "1.5s") → ms. 없으면 null. */
export function parseRetryDelayMs(body: unknown): number | null {
  const details = (body as { error?: { details?: Array<{ retryDelay?: unknown }> } } | null)?.error?.details;
  if (!Array.isArray(details)) return null;
  for (const d of details) {
    if (typeof d?.retryDelay !== 'string') continue;
    const m = /^(\d+(?:\.\d+)?)s$/.exec(d.retryDelay.trim());
    if (m) return Math.ceil(Number(m[1]) * 1000);
  }
  return null;
}

/** 재시도 대기(ms): retryDelay → Retry-After(초) → 지수(10s,20s,40s). 최대 60s. attempt 는 0부터. */
export function retryWaitMs(body: unknown, retryAfterHeader: string | null, attempt: number): number {
  let ms = parseRetryDelayMs(body);
  if (ms === null) {
    const sec = retryAfterHeader === null ? NaN : Number(retryAfterHeader);
    ms = Number.isFinite(sec) && sec >= 0 ? sec * 1000 : 10_000 * 2 ** attempt;
  }
  return Math.min(ms, MAX_WAIT_MS);
}

export interface GeminiOptions {
  model?: string;
  /** 분당 호출 수 (기본 env GEMINI_RPM → 15) */
  rpm?: string | number;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  timeoutMs?: number;
}

/** Gemini REST API (generateContent, JSON 모드). GEMINI_API_KEY 필요. */
export class GeminiProvider implements AiProvider {
  id: string;
  calls = 0;
  private readonly model: string;
  private readonly intervalMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private lastRequestAt: number | null = null;

  constructor(
    private readonly apiKey: string,
    opts: GeminiOptions = {},
  ) {
    this.model = opts.model || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    this.id = `gemini:${this.model}`;
    this.intervalMs = throttleIntervalMs(opts.rpm ?? process.env.GEMINI_RPM);
    this.fetchFn = opts.fetch ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = opts.now ?? Date.now;
    this.timeoutMs = opts.timeoutMs ?? 60_000;
  }

  /** 직전 요청과의 간격이 intervalMs 미만이면 그만큼 대기한 뒤 시각을 기록. */
  private async throttle(): Promise<void> {
    if (this.lastRequestAt !== null) {
      const wait = this.lastRequestAt + this.intervalMs - this.now();
      if (wait > 0) await this.sleep(wait);
    }
    this.lastRequestAt = this.now();
  }

  async enrich(input: AiInput): Promise<unknown> {
    return this.generateJson(SYSTEM_PROMPT, buildUserPrompt(input), 2048);
  }

  /** 시스템·사용자 프롬프트를 보내고 JSON 모드 응답을 파싱해 돌려준다 (재시도·호출 간격 포함). */
  async generateJson(system: string, user: string, maxOutputTokens: number): Promise<unknown> {
    const path = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
    const init: RequestInit = {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens },
      }),
    };
    this.calls++;

    let res: GeminiResponse | undefined;
    for (let attempt = 0; ; attempt++) {
      await this.throttle();
      let status = 0;
      let waitMs = 10_000 * 2 ** attempt;
      try {
        const r = await this.fetchFn(path, { ...init, signal: AbortSignal.timeout(this.timeoutMs) });
        status = r.status;
        if (r.ok) {
          res = (await r.json()) as GeminiResponse;
          break;
        }
        if (status !== 429 && status !== 503) throw Object.assign(new HttpError(`HTTP ${status} ${path}`, status), { noRetry: true });
        const body = await r.json().catch(() => null);
        waitMs = retryWaitMs(body, r.headers.get('retry-after'), attempt);
      } catch (e) {
        if ((e as { noRetry?: boolean }).noRetry) throw e;
        // 네트워크 오류·타임아웃은 503 과 같이 취급
        if (attempt >= MAX_RETRIES) throw e;
        waitMs = Math.min(waitMs, MAX_WAIT_MS);
        await this.sleep(waitMs);
        continue;
      }
      if (attempt >= MAX_RETRIES) {
        const msg = `HTTP ${status} ${path} (재시도 ${MAX_RETRIES}회 후 포기)`;
        throw status === 429 ? new RateLimitError(msg) : new HttpError(msg, status);
      }
      await this.sleep(waitMs);
    }

    const text = res?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!text) throw new Error(`Gemini 응답이 비어 있음 (${res?.promptFeedback?.blockReason ?? res?.candidates?.[0]?.finishReason ?? 'unknown'})`);
    // JSON 모드여도 코드펜스가 섞이는 경우 방어
    const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    return JSON.parse(cleaned);
  }
}
