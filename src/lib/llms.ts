// /llms.txt · /llms-full.txt 본문 생성기. astro:content 에 의존하지 않는 순수 함수만 둔다(vitest 대상).
import type { Grant, Refund } from './schema';
import { AUDIENCES, BENEFIT_TYPES } from './schema';
import { daysLeft, getStatus, getStatusView, statusRank } from './status';
import { formatDotted } from './date';
import { AUDIENCE_LABELS, BENEFIT_LABELS, SOURCE_ATTRIBUTION } from './labels';
import { NOT_OFFICIAL_NOTICE, SITE_DESCRIPTION, SITE_NAME } from './site';

export interface LlmsRefund {
  slug: string;
  data: Refund;
  body: string;
}

export interface LlmsInput {
  siteUrl: string;
  /** KST YYYY-MM-DD */
  today: string;
  preview: boolean;
  refunds: LlmsRefund[];
  grants: Grant[];
}

const REPRESENTATIVE_LIMIT = 5;
/** 대표 공고에서 제외할 마감 임박 기준(일). llms.txt 는 빌드 후 하루 이상 읽힐 수 있어 곧 마감될 공고는 대표로 두지 않는다. */
const REPRESENTATIVE_MIN_DAYS_LEFT = 3;

function esc(text: string): string {
  return text.replace(/\[/g, '\\[').replace(/\]/g, '\\]');
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function link(text: string, url: string): string {
  return `[${esc(oneLine(text))}](${url})`;
}

function base(input: LlmsInput): string {
  return input.siteUrl.replace(/\/+$/, '');
}

function previewStub(): string {
  return `# ${SITE_NAME}\n\n> 미리보기 빌드입니다. 실데이터가 아니므로 내용을 제공하지 않습니다.\n`;
}

function verifiedRefunds(input: LlmsInput): LlmsRefund[] {
  return input.refunds
    .filter((r) => r.data.reviewStatus === 'verified')
    .sort((a, b) => a.data.order - b.data.order || a.slug.localeCompare(b.slug));
}

/** 접수 가능·예정 공고: active + 샘플 아님 + 마감 아님 (색인 여부 무관). */
function liveGrants(input: LlmsInput): Grant[] {
  return input.grants.filter(
    (g) => g.lifecycle === 'active' && !g.isSample && getStatus(g.period, input.today) !== 'closed',
  );
}

function compareGrants(today: string) {
  return (a: Grant, b: Grant): number => {
    const ra = statusRank(getStatus(a.period, today));
    const rb = statusRank(getStatus(b.period, today));
    if (ra !== rb) return ra - rb;
    const ea = a.period.endDate ?? '9999-99-99';
    const eb = b.period.endDate ?? '9999-99-99';
    if (ea !== eb) return ea < eb ? -1 : 1;
    return a.title.localeCompare(b.title, 'ko') || a.id.localeCompare(b.id);
  };
}

function indexableGrants(input: LlmsInput): Grant[] {
  return liveGrants(input)
    .filter((g) => g.indexable)
    .sort(compareGrants(input.today));
}

function header(input: LlmsInput): string[] {
  const attribution = (['gov24', 'bizinfo', 'kstartup'] as const).map((s) => SOURCE_ATTRIBUTION[s]).join(', ');
  return [
    `# ${SITE_NAME}`,
    '',
    `> ${SITE_DESCRIPTION}`,
    '',
    `- ${NOT_OFFICIAL_NOTICE}. 신청·자격은 반드시 공식 기관 페이지에서 최종 확인하세요.`,
    `- 데이터 출처: ${attribution} — 공공누리 출처표시.`,
    `- 기준일: ${input.today}`,
    '',
  ];
}

function principles(): string[] {
  return [
    '## 이용 원칙',
    '- 금액·신청기간·신청 URL은 공공 API 원문 데이터를 그대로 사용합니다.',
    '- 공고 요약·체크리스트·FAQ는 AI가 원문을 바탕으로 정리한 것으로 오류가 있을 수 있습니다.',
    '- 환급금 사칭 문자 주의: 문자·메신저 링크 대신 공식 사이트 주소로 직접 접속하세요.',
    '',
  ];
}

export function buildLlmsTxt(input: LlmsInput): string {
  if (input.preview) return previewStub();
  const site = base(input);
  const lines = header(input);

  lines.push('## 숨은 환급금');
  for (const r of verifiedRefunds(input)) {
    lines.push(
      `- ${link(r.data.title, `${site}/refunds/${r.slug}`)}: ${oneLine(r.data.summary)} (조회처: ${oneLine(r.data.agency)})`,
    );
  }
  lines.push('');

  const live = liveGrants(input);
  const rep = indexableGrants(input).filter((g) => {
    const left = daysLeft(g.period, input.today);
    return left === null || left >= REPRESENTATIVE_MIN_DAYS_LEFT;
  });
  // 상대 표현(D-3, 오늘 마감) 대신 절대 날짜를 쓴다: 파일이 빌드 다음 날 읽혀도 틀리지 않게.
  const grantLine = (g: Grant) =>
    `  - ${link(g.title, `${site}/grants/${g.id}`)} — ${oneLine(g.agency)} · ${periodText(g, input.today)}`;

  lines.push('## 지원사업 카테고리', '### 대상별');
  for (const a of AUDIENCES) {
    const count = live.filter((g) => g.audiences.includes(a)).length;
    if (count === 0) continue;
    lines.push(`- ${link(AUDIENCE_LABELS[a], `${site}/?a=${a}`)}: 접수 가능·예정 공고 ${count}건`);
    for (const g of rep.filter((x) => x.audiences.includes(a)).slice(0, REPRESENTATIVE_LIMIT)) lines.push(grantLine(g));
  }
  lines.push('', '### 지원 유형별');
  for (const t of BENEFIT_TYPES) {
    const count = live.filter((g) => g.benefitTypes.includes(t)).length;
    if (count === 0) continue;
    lines.push(`- ${link(BENEFIT_LABELS[t], `${site}/?t=${t}`)}: 접수 가능·예정 공고 ${count}건`);
    for (const g of rep.filter((x) => x.benefitTypes.includes(t)).slice(0, REPRESENTATIVE_LIMIT)) lines.push(grantLine(g));
  }
  lines.push('');

  lines.push(...principles(), '## 더 보기');
  lines.push(`- ${link('전체 텍스트 버전', `${site}/llms-full.txt`)}`);
  lines.push(`- ${link('사이트맵', `${site}/sitemap-index.xml`)}`);
  return lines.join('\n') + '\n';
}

function regionText(g: Grant): string {
  const r = g.regions.includes('전국') ? '전국' : g.regions.join('·');
  return g.regionDetail ? `${r} ${oneLine(g.regionDetail)}` : r;
}

function periodText(g: Grant, today: string): string {
  const p = g.period;
  if (p.kind === 'fixed' && (p.startDate || p.endDate)) {
    return `${p.startDate ? formatDotted(p.startDate) : ''} ~ ${p.endDate ? formatDotted(p.endDate) : ''}`.trim();
  }
  return getStatusView(p, today).text;
}

export function buildLlmsFullTxt(input: LlmsInput): string {
  if (input.preview) return previewStub();
  const site = base(input);
  const lines = header(input);

  lines.push('## 숨은 환급금 (전문)', '');
  for (const r of verifiedRefunds(input)) {
    const d = r.data;
    lines.push(`### ${oneLine(d.title)}`);
    lines.push(`- URL: ${site}/refunds/${r.slug}`);
    lines.push(`- 조회처: ${oneLine(d.agency)}`);
    lines.push(`- 공식 사이트: ${link(d.officialName, d.officialUrl)}`);
    lines.push(`- 기준일: ${d.updatedAt}`, '');
    lines.push(oneLine(d.summary), '');
    lines.push(`**대상**: ${oneLine(d.eligibility)}`, '');
    if (d.howTo.length > 0) {
      lines.push('**조회·신청 방법**');
      d.howTo.forEach((s, i) => lines.push(`${i + 1}. ${oneLine(s)}`));
      lines.push('');
    }
    if (d.cautions.trim()) lines.push(`**주의할 점**: ${oneLine(d.cautions)}`, '');
    const body = r.body.trim();
    if (body) lines.push(body, '');
  }

  const grants = indexableGrants(input);
  lines.push(`## 지원사업 (AI 요약 완료 공고, ${grants.length}건)`);
  for (const g of grants) {
    const parts = [
      `${link(g.title, `${site}/grants/${g.id}`)} — ${oneLine(g.agency)}`,
      regionText(g),
      periodText(g, input.today),
    ];
    if (g.audiences.length > 0) parts.push(`대상: ${g.audiences.map((a) => AUDIENCE_LABELS[a]).join(', ')}`);
    if (g.benefitTypes.length > 0) parts.push(`유형: ${g.benefitTypes.map((t) => BENEFIT_LABELS[t]).join(', ')}`);
    if (g.benefit.amountText) parts.push(`금액: ${oneLine(g.benefit.amountText)}`);
    lines.push(`- ${parts.join(' · ')}`);
  }
  lines.push('', ...principles());
  return lines.join('\n') + '\n';
}
