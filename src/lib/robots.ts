// robots.txt 생성기 (순수 함수 — 테스트에서 그대로 검사한다).
//
// 특정 봇 그룹(User-agent: GPTBot 등)에 해당하는 크롤러는 `*` 그룹을 무시하므로,
// 공통 Disallow 규칙은 그룹마다 반복해서 적는다 (RFC 9309).

/** AI 검색·답변 에이전트. 명시적으로 허용해 인용·답변 근거로 쓰일 수 있게 한다. */
export const AI_CRAWLERS = [
  'GPTBot', // OpenAI 학습·검색
  'OAI-SearchBot', // ChatGPT 검색
  'ChatGPT-User', // ChatGPT 사용자 요청 시 방문
  'PerplexityBot',
  'Perplexity-User',
  'ClaudeBot',
  'Claude-SearchBot',
  'Claude-User',
  'Google-Extended', // Gemini 학습·grounding (AI Overviews 는 Googlebot 이 담당)
  'Applebot-Extended',
  'Yeti', // 네이버 검색·AI 브리핑
] as const;

/** 크롤링 대상이 아닌 경로: MCP 엔드포인트(POST 전용)와 MCP용 내부 인덱스. */
export const DISALLOWED_PATHS = ['/mcp', '/mcp-data/'] as const;

function rules(): string[] {
  return ['Allow: /', ...DISALLOWED_PATHS.map((p) => `Disallow: ${p}`)];
}

export function buildRobots(siteUrl: string): string {
  const base = siteUrl.replace(/\/$/, '');
  const lines = [
    'User-agent: *',
    ...rules(),
    '',
    '# AI 검색·답변 에이전트 — 명시적 허용',
    ...AI_CRAWLERS.map((ua) => `User-agent: ${ua}`),
    ...rules(),
    '',
    `Sitemap: ${base}/sitemap-index.xml`,
  ];
  return `${lines.join('\n')}\n`;
}
