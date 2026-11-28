import { buildUserPrompt, SYSTEM_PROMPT } from './prompt';
import type { AiInput, AiProvider } from './provider';
import { fetchJson } from '../sources/types';

interface GeminiResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }>;
  promptFeedback?: { blockReason?: string };
}

/** Gemini REST API (generateContent, JSON 모드). GEMINI_API_KEY 필요. */
export class GeminiProvider implements AiProvider {
  id: string;
  calls = 0;

  constructor(
    private readonly apiKey: string,
    private readonly model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  ) {
    this.id = `gemini:${model}`;
  }

  async enrich(input: AiInput): Promise<unknown> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
    this.calls++;
    const res = await fetchJson<GeminiResponse>(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: buildUserPrompt(input) }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 2048 },
      }),
      timeoutMs: 60_000,
      retries: 2,
    });
    const text = res.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!text) throw new Error(`Gemini 응답이 비어 있음 (${res.promptFeedback?.blockReason ?? res.candidates?.[0]?.finishReason ?? 'unknown'})`);
    // JSON 모드여도 코드펜스가 섞이는 경우 방어
    const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    return JSON.parse(cleaned);
  }
}
