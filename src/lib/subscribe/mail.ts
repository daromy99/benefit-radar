// 메일 본문 템플릿. 모든 메일 하단에 원클릭 수신거부 링크를 넣는다.
import { formatDotted } from '../date';
import { AUDIENCE_LABELS } from '../labels';
import type { Audience } from '../constants';
import { ANY, escapeHtml } from './validate';
import type { MailMessage } from './types';

export const DEFAULT_SITE_URL = 'https://mybenefitradar.com';

export function conditionText(region: string, target: string): string {
  const t = target === ANY ? '전체 대상' : (AUDIENCE_LABELS[target as Audience] ?? target);
  return `지역: ${region === ANY ? '전체' : region} · 대상: ${t}`;
}

export function unsubscribeUrl(siteUrl: string, token: string): string {
  return `${siteUrl}/api/unsubscribe?token=${token}`;
}

function unsubHeaders(siteUrl: string, token: string): Record<string, string> {
  return {
    'List-Unsubscribe': `<${unsubscribeUrl(siteUrl, token)}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

const NOT_OFFICIAL = '혜택레이더는 정부·공공기관의 공식 사이트가 아닙니다. 신청 전 공식 링크에서 내용을 확인하세요.';

function footerHtml(siteUrl: string, unsubToken: string, extra: string): string {
  return `<hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0">
<p style="font-size:12px;color:#6b7280;line-height:1.6">${extra}${escapeHtml(NOT_OFFICIAL)}<br>
더 이상 받고 싶지 않으시면 <a href="${unsubscribeUrl(siteUrl, unsubToken)}">여기를 눌러 즉시 수신거부</a>하세요. (로그인 불필요, 한 번 클릭하면 끝)</p>`;
}

function footerText(siteUrl: string, unsubToken: string, extra: string): string {
  return `\n---\n${extra}${NOT_OFFICIAL}\n수신거부(원클릭): ${unsubscribeUrl(siteUrl, unsubToken)}\n`;
}

export function verificationMail(p: {
  to: string;
  siteUrl: string;
  verifyToken: string;
  unsubToken: string;
  region: string;
  target: string;
}): MailMessage {
  const link = `${p.siteUrl}/api/verify?token=${p.verifyToken}`;
  const cond = conditionText(p.region, p.target);
  const extra = '본인이 신청하지 않았다면 이 메일을 무시하시면 됩니다. 인증 전에는 알림이 발송되지 않습니다.<br>';
  return {
    to: p.to,
    subject: '[혜택레이더] 마감 알림 신청 확인 — 링크를 눌러 완료해 주세요',
    html: `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;color:#111827">
<h1 style="font-size:20px">마감 알림 신청을 확인해 주세요</h1>
<p>아래 조건으로 알림을 신청하셨습니다.</p>
<p style="background:#f3f4f6;padding:10px 12px;border-radius:8px">${escapeHtml(cond)}</p>
<p><a href="${link}" style="display:inline-block;background:#1d4ed8;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700">신청 완료하기</a></p>
<p style="font-size:13px;color:#6b7280">버튼이 안 눌리면 주소를 복사해 열어 주세요:<br>${link}</p>
<p style="font-size:13px;color:#6b7280">이 링크는 3일간 유효합니다. 완료 후에는 새 공고와 마감 3일 전 공고가 있는 날에만 하루 1통 보내 드립니다.</p>
${footerHtml(p.siteUrl, p.unsubToken, extra)}</div>`,
    text: `마감 알림 신청을 확인해 주세요.\n${cond}\n\n신청 완료하기: ${link}\n(링크는 3일간 유효합니다)\n${footerText(p.siteUrl, p.unsubToken, '본인이 신청하지 않았다면 무시하세요. 인증 전에는 알림이 발송되지 않습니다.\n')}`,
    headers: unsubHeaders(p.siteUrl, p.unsubToken),
  };
}

export interface DigestItem {
  id: string;
  title: string;
  agency: string;
  endDate: string | null;
}

export interface Digest {
  newItems: DigestItem[];
  newTotal: number;
  closingItems: DigestItem[];
  closingTotal: number;
}

export function digestSubject(d: Digest, today: string): string {
  const parts: string[] = [];
  if (d.closingTotal) parts.push(`마감 D-3 ${d.closingTotal}건`);
  if (d.newTotal) parts.push(`새 공고 ${d.newTotal}건`);
  const [, m, day] = today.split('-');
  return `[혜택레이더] ${parts.join(' · ')} (${Number(m)}/${Number(day)})`;
}

export function digestMail(p: {
  to: string;
  siteUrl: string;
  unsubToken: string;
  region: string;
  target: string;
  digest: Digest;
  today: string;
  consentDate: string | null;
}): MailMessage {
  const { digest: d } = p;
  const section = (title: string, items: DigestItem[], total: number, withDate: boolean) => {
    if (!items.length) return { html: '', text: '' };
    const li = items
      .map((it) => {
        const url = `${p.siteUrl}/grants/${it.id}`;
        const due = withDate && it.endDate ? ` · 마감 ${formatDotted(it.endDate)}` : '';
        return {
          h: `<li style="margin:0 0 10px"><a href="${url}" style="font-weight:700;color:#1d4ed8">${escapeHtml(it.title)}</a><br><span style="font-size:13px;color:#6b7280">${escapeHtml(it.agency)}${due}</span></li>`,
          t: `- ${it.title} (${it.agency}${due})\n  ${url}`,
        };
      });
    const more = total > items.length ? `외 ${total - items.length}건은 사이트에서 확인하세요.` : '';
    return {
      html: `<h2 style="font-size:16px;margin:20px 0 8px">${escapeHtml(title)} (${total})</h2><ul style="padding-left:18px;margin:0">${li.map((x) => x.h).join('')}</ul>${more ? `<p style="font-size:13px;color:#6b7280">${more}</p>` : ''}`,
      text: `\n■ ${title} (${total})\n${li.map((x) => x.t).join('\n')}\n${more}`,
    };
  };
  const closing = section('마감 D-3 공고', d.closingItems, d.closingTotal, true);
  const fresh = section('새로 등록된 공고', d.newItems, d.newTotal, false);
  const cond = conditionText(p.region, p.target);
  const extra = `수신 조건 — ${cond}${p.consentDate ? ` (수신 동의일 ${p.consentDate})` : ''}<br>`;
  const extraText = `수신 조건 — ${cond}${p.consentDate ? ` (수신 동의일 ${p.consentDate})` : ''}\n`;
  return {
    to: p.to,
    subject: digestSubject(d, p.today),
    html: `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;color:#111827">
<h1 style="font-size:20px">오늘의 혜택 알림</h1>${closing.html}${fresh.html}
<p style="margin-top:20px"><a href="${p.siteUrl}/">혜택레이더에서 전체 보기 →</a></p>
${footerHtml(p.siteUrl, p.unsubToken, extra)}</div>`,
    text: `오늘의 혜택 알림\n${closing.text}${fresh.text}\n\n전체 보기: ${p.siteUrl}/\n${footerText(p.siteUrl, p.unsubToken, extraText)}`,
    headers: unsubHeaders(p.siteUrl, p.unsubToken),
  };
}
