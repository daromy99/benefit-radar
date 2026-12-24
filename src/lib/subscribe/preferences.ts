// GET/POST /preferences?token=... — 구독자 알림 조건 변경 페이지 (서버 렌더링 HTML).
// 인증은 메일 하단 링크에 들어 있는 unsubscribe_token(64자리 16진수) 그대로 쓴다. 로그인·비밀번호 없음.
// - GET: 현재 조건(지역 1개 + 대상 다중 + 혜택 유형 다중)을 체크박스로 보여 준다. 이메일은 마스킹.
// - POST: 같은 출처 요청만 허용하고, 인증 완료(verified = 1)된 구독자 행만 갱신한다.
//   잘못된 토큰과 미인증 토큰은 같은 안내 화면(404)으로 응답해 존재 여부를 드러내지 않는다.
import { AUDIENCES, BENEFIT_TYPES, REGIONS } from '../constants';
import { isSameOriginRequest } from '../http/origin';
import { AUDIENCE_LABELS, BENEFIT_LABELS } from '../labels';
import type { SubscribeDeps } from './http';
import { hasBenefitTypesColumn } from './schema';
import { ANY, selectionValues } from './selection';
import type { Subscriber } from './types';
import { escapeHtml, isToken, maskEmail, parseBenefits, parseRegion, parseTarget } from './validate';

export const PREFERENCES_PATH = '/preferences';

/** 폼 본문 상한 (일반적인 체크박스 폼은 1KB 미만). */
const MAX_FORM_BYTES = 8192;

const HEADERS = {
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow',
  'x-content-type-options': 'nosniff',
  // 같은 출처 폼 POST 에서 브라우저가 Origin 헤더를 정상 값으로 보내게 한다 (no-referrer 면 Chromium 이 Origin: null 을 보냄).
  'referrer-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
} as const;

const STYLE = `body{font-family:system-ui,-apple-system,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;max-width:520px;margin:0 auto;padding:28px 18px 56px;color:#111827;line-height:1.6;background:#fff}
h1{font-size:22px;margin:0 0 8px}p.lead{color:#6b7280;font-size:14px;margin:0 0 16px}
.mask{display:inline-block;background:#eff6ff;color:#1e3a8a;border-radius:8px;padding:6px 12px;font-weight:700;margin:0 0 18px}
fieldset{border:1px solid #e5e7eb;border-radius:12px;padding:12px 14px 14px;margin:0 0 14px;min-width:0}
legend{font-weight:700;font-size:15px;padding:0 4px}legend small{font-weight:400;color:#6b7280;font-size:12px}
.chips{display:flex;flex-wrap:wrap;gap:8px}
.chip{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:6px 14px;border-radius:999px;border:1px solid #d1d5db;background:#fff;color:#111827;font-size:15px;font-weight:600;cursor:pointer;user-select:none}
.chip input{width:16px;height:16px;margin:0;accent-color:#1d4ed8}
.chip:has(input:checked){background:#eff6ff;border-color:#1d4ed8;color:#1e3a8a}
select{width:100%;min-height:44px;border-radius:10px;border:1px solid #d1d5db;padding:8px 12px;font-size:16px;background:#fff;color:#111827;box-sizing:border-box}
button{width:100%;min-height:48px;background:#1d4ed8;color:#fff;border:0;border-radius:10px;padding:12px 20px;font-size:16px;font-weight:700;cursor:pointer;margin-top:4px}
.msg{background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;border-radius:10px;padding:10px 12px;font-weight:700;margin:0 0 14px}
.err{background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:10px;padding:10px 12px;font-weight:700;margin:0 0 14px}
.note{color:#6b7280;font-size:12px;margin:14px 0 0}a{color:#1d4ed8}
button,a.b{display:inline-block;background:#1d4ed8;color:#fff;border:0;border-radius:8px;padding:12px 20px;font-size:16px;font-weight:700;text-decoration:none}`;

const esc = (s: unknown) => escapeHtml(String(s ?? ''));

function page(status: number, title: string, bodyHtml: string, extra: Record<string, string> = {}): Response {
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${esc(title)} · 혜택레이더</title><style>${STYLE}</style></head>
<body>${bodyHtml}<p class="note"><a href="/">혜택레이더 홈으로</a></p></body></html>`;
  return new Response(html, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', ...HEADERS, ...extra },
  });
}

/** 체크박스는 HTML 폼에서 '전체'와 개별 값이 함께 올 수 있다. '전체'는 개별 값이 있으면 무시한다. */
function withoutAny(values: unknown[]): unknown[] {
  return values.filter((v) => v !== ANY);
}

interface PrefValues {
  region: string;
  target: string;
  benefitTypes: string | null;
}

function checkboxes(name: string, allowed: readonly string[], labels: Record<string, string>, anyLabel: string, stored: string | null | undefined): string {
  const picked = selectionValues(stored, allowed);
  const all = picked.length === 0;
  const box = (value: string, label: string, checked: boolean) =>
    `<label class="chip"><input type="checkbox" name="${esc(name)}" value="${esc(value)}"${checked ? ' checked' : ''}><span>${esc(label)}</span></label>`;
  return [
    box(ANY, anyLabel, all),
    ...allowed.map((v) => box(v, labels[v] ?? v, !all && picked.includes(v))),
  ].join('');
}

function renderPreferences(
  status: number,
  token: string,
  emailMasked: string,
  v: PrefValues,
  opts: { withBenefits: boolean; notice?: string; error?: string },
): Response {
  const region = v.region === ANY || (REGIONS as readonly string[]).includes(v.region) ? v.region : ANY;
  const regionOptions = [
    `<option value="${esc(ANY)}"${region === ANY ? ' selected' : ''}>전체 지역</option>`,
    ...REGIONS.map((r) => {
      const label = r === '전국' ? '전국(전국 공고만)' : r;
      return `<option value="${esc(r)}"${region === r ? ' selected' : ''}>${esc(label)}</option>`;
    }),
  ].join('');
  const benefitFieldset = opts.withBenefits
    ? `<fieldset><legend>혜택 유형 <small>(복수 선택 가능)</small></legend><div class="chips">${checkboxes('benefit_types', BENEFIT_TYPES, BENEFIT_LABELS, '전체 유형', v.benefitTypes)}</div></fieldset>`
    : '';
  const body = `<h1>알림 조건 변경</h1>
<p class="lead">구독 중인 이메일과 조건입니다. 바꾸고 싶은 항목을 고른 뒤 저장하세요.</p>
<p class="mask">${esc(emailMasked)}</p>
${opts.notice ? `<p class="msg" role="status">${esc(opts.notice)}</p>` : ''}
${opts.error ? `<p class="err" role="alert">${esc(opts.error)}</p>` : ''}
<form method="post" action="${PREFERENCES_PATH}" novalidate>
<input type="hidden" name="token" value="${esc(token)}">
<fieldset><legend>지역 <small>(1개 선택)</small></legend><select name="region" aria-label="지역">${regionOptions}</select></fieldset>
<fieldset><legend>대상 <small>(복수 선택 가능)</small></legend><div class="chips">${checkboxes('target_group', AUDIENCES, AUDIENCE_LABELS, '전체 대상', v.target)}</div></fieldset>
${benefitFieldset}
<div aria-hidden="true" style="position:absolute;left:-9999px;height:0;overflow:hidden"><label>웹사이트 <input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
<button type="submit">조건 저장하기</button>
</form>
<p class="note">저장하면 다음 알림부터 새 조건이 적용됩니다. 알림을 멈추려면 메일 하단의 수신거부를 눌러 주세요.</p>`;
  return page(status, '알림 조건 변경', body);
}

/**
 * GET: 현재 조건 편집 화면. POST: 조건 갱신.
 * 토큰은 메일 하단 링크의 unsubscribe_token(64자리 16진수)과 같다.
 */
export async function handlePreferences(request: Request, deps: Pick<SubscribeDeps, 'db' | 'siteUrl'>): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') {
    return page(405, '지원하지 않는 요청', '<p>잘못된 접근입니다.</p>', { allow: 'GET, POST' });
  }
  const url = new URL(request.url);
  let rawToken: unknown = url.searchParams.get('token');
  let form: FormData | null = null;
  if (request.method === 'POST') {
    if (!isSameOriginRequest(request, { siteUrl: deps.siteUrl, allowMissingOrigin: false })) {
      return page(403, '허용되지 않은 요청', '<p>허용되지 않은 요청입니다.</p>');
    }
    const len = Number(request.headers.get('content-length') ?? 0);
    if (Number.isFinite(len) && len > MAX_FORM_BYTES) return page(400, '잘못된 요청', '<p>요청을 읽을 수 없습니다.</p>');
    form = await request.formData().catch(() => null);
    if (!form) return page(400, '잘못된 요청', '<p>요청을 읽을 수 없습니다.</p>');
    const fromForm = form.get('token');
    if (typeof fromForm === 'string' && fromForm !== '') rawToken = fromForm;
  }
  if (!isToken(rawToken)) {
    return page(400, '유효하지 않은 링크', '<p>링크가 올바르지 않습니다. 메일의 링크를 다시 눌러 주세요.</p>');
  }

  // 미인증 행과 없는 토큰은 같은 응답 — 구독 여부·가입 여부를 드러내지 않는다.
  const sub = (await deps.db.all<Subscriber>('SELECT * FROM subscribers WHERE unsubscribe_token = ? AND verified = 1', [rawToken]))[0];
  if (!sub) {
    return page(404, '유효하지 않은 링크', '<p>링크가 유효하지 않거나 만료되었습니다. 최신 알림 메일의 링크를 다시 눌러 주세요.</p>');
  }

  const withBenefits = await hasBenefitTypesColumn(deps.db);
  const current: PrefValues = {
    region: parseRegion(sub.region) ?? ANY,
    target: sub.target_group ?? ANY,
    benefitTypes: withBenefits ? (sub.benefit_types ?? ANY) : null,
  };
  const masked = maskEmail(sub.email);

  if (request.method === 'GET') {
    return renderPreferences(200, rawToken, masked, current, { withBenefits });
  }

  // 허니팟: 사람에게 보이지 않는 필드가 채워지면 봇 → 저장하지 않고 성공 화면처럼 응답한다.
  const site = form!.get('website');
  if (typeof site === 'string' && site !== '') {
    return renderPreferences(200, rawToken, masked, current, { withBenefits, notice: '알림 조건이 저장되었습니다.' });
  }

  // subscribe 와 같은 정규화: 지역 1개 + 대상 다중 + 혜택 유형 다중, 모두 고르거나 아무것도 없으면 '전체'.
  const region = parseRegion(form!.get('region'));
  if (!region) return renderPreferences(400, rawToken, masked, current, { withBenefits, error: '지역 값이 올바르지 않습니다.' });
  const target = parseTarget(withoutAny(form!.getAll('target_group')));
  if (!target) return renderPreferences(400, rawToken, masked, current, { withBenefits, error: '대상 값이 올바르지 않습니다.' });
  let benefitTypes: string | null = null;
  if (withBenefits) {
    benefitTypes = parseBenefits(withoutAny(form!.getAll('benefit_types')));
    if (!benefitTypes) {
      return renderPreferences(400, rawToken, masked, current, { withBenefits, error: '혜택 유형 값이 올바르지 않습니다.' });
    }
  }

  const updated = withBenefits
    ? await deps.db.run('UPDATE subscribers SET region = ?, target_group = ?, benefit_types = ? WHERE id = ? AND verified = 1', [
        region,
        target,
        benefitTypes,
        sub.id,
      ])
    : // 0002 마이그레이션 전 DB: 혜택 유형 컬럼이 없으므로 지역·대상만 저장한다.
      await deps.db.run('UPDATE subscribers SET region = ?, target_group = ? WHERE id = ? AND verified = 1', [region, target, sub.id]);
  if (updated.changes === 0) {
    // 그사이 수신거부되었거나 인증이 풀린 경우 — 없는 토큰과 같은 응답.
    return page(404, '유효하지 않은 링크', '<p>링크가 유효하지 않거나 만료되었습니다. 최신 알림 메일의 링크를 다시 눌러 주세요.</p>');
  }
  return renderPreferences(200, rawToken, masked, { region, target, benefitTypes }, { withBenefits, notice: '알림 조건이 저장되었습니다.' });
}
