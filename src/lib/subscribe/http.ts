// /api/subscribe · /api/verify · /api/unsubscribe. 요청 본문·IP 원문은 저장하지 않는다.
import { isSameOriginRequest } from '../http/origin';
import { digestMailFooterNote } from './notes';
import { verificationMail } from './mail';
import { allow } from './ratelimit';
import { ANY } from './selection';
import type { MailSender, SubDb, Subscriber } from './types';
import { escapeHtml, isToken, newToken, normalizeEmail, parseBenefits, parseRegion, parseTarget, sha256Hex } from './validate';

export const SUBSCRIBE_PATHS = ['/api/subscribe', '/api/verify', '/api/unsubscribe'] as const;

export interface SubscribeDeps {
  db: SubDb;
  /** 발송 불가(시크릿 미등록)이면 null → 신청을 받지 않고 503 */
  sendMail: MailSender | null;
  siteUrl: string;
  now?: () => number;
  rateSalt?: string;
}

export const LIMITS = {
  perIp10Min: 5,
  perIpDay: 20,
  /** 인증 메일 전체 일일 상한 — Brevo 무료 300통 중 알림 발송분을 남겨 둔다 */
  globalVerifyPerDay: 60,
  resendCooldownMs: 10 * 60 * 1000,
  verifyTtlMs: 3 * 24 * 60 * 60 * 1000,
  maxBody: 2048,
};

const NO_STORE = { 'cache-control': 'no-store' };

/**
 * 0002 마이그레이션(benefit_types)이 아직 적용되지 않은 DB 에서도 신청이 500 으로 깨지지 않게 방어한다.
 * 한 번 확인한 결과는 DB 객체별로 기억한다. (같은 DB 면 매 요청마다 조회하지 않는다)
 */
const benefitColumnCache = new WeakMap<object, boolean>();

async function hasBenefitTypesColumn(db: SubDb): Promise<boolean> {
  const cached = benefitColumnCache.get(db);
  if (cached !== undefined) return cached;
  let ok = true;
  try {
    await db.all('SELECT benefit_types FROM subscribers LIMIT 1');
  } catch {
    ok = false;
    // 배포 로그에 남겨 마이그레이션 누락을 알아채게 한다 (요청은 계속 처리).
    console.warn('[subscribe] subscribers.benefit_types 컬럼이 없어 혜택 유형 조건을 저장하지 않습니다. migrations/0002_subscriber_benefit_types.sql 을 적용하세요.');
  }
  benefitColumnCache.set(db, ok);
  return ok;
}

function json(status: number, body: Record<string, unknown>, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...NO_STORE, ...extra },
  });
}

function page(status: number, title: string, bodyHtml: string): Response {
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)} · 혜택레이더</title>
<style>body{font-family:system-ui,sans-serif;max-width:480px;margin:12vh auto;padding:0 20px;color:#111827;line-height:1.6}h1{font-size:22px}button,a.b{display:inline-block;background:#1d4ed8;color:#fff;border:0;border-radius:8px;padding:12px 20px;font-size:16px;font-weight:700;text-decoration:none;cursor:pointer}p.s{color:#6b7280;font-size:13px}</style></head>
<body><h1>${escapeHtml(title)}</h1>${bodyHtml}<p><a href="/">혜택레이더 홈으로</a></p></body></html>`;
  return new Response(html, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex', ...NO_STORE },
  });
}

export const GENERIC_OK =
  '입력하신 주소로 인증 메일을 보냈습니다. 메일의 링크를 눌러야 신청이 완료됩니다. (이미 구독 중이면 메일이 오지 않을 수 있습니다. 조건을 바꾸려면 기존 알림 메일의 수신거부 후 다시 신청해 주세요.)';

async function clientKey(request: Request, salt: string): Promise<string> {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  return (await sha256Hex(`${salt}|${ip}`)).slice(0, 24);
}

function sameOrigin(request: Request, siteUrl: string): boolean {
  // Origin 필수. same-origin 문서에서 Referrer-Policy 때문에 Origin: null 이 온 경우는 Sec-Fetch-Site 로 확인한다.
  return isSameOriginRequest(request, { siteUrl, allowMissingOrigin: false });
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const ctype = (request.headers.get('content-type') ?? '').toLowerCase();
  if (!ctype.startsWith('application/json')) return null;
  const text = await request.text();
  if (new TextEncoder().encode(text).length > LIMITS.maxBody) return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function handleSubscribe(request: Request, deps: SubscribeDeps): Promise<Response> {
  if (request.method !== 'POST') return json(405, { ok: false, error: 'POST만 지원합니다.' }, { allow: 'POST' });
  if (!sameOrigin(request, deps.siteUrl)) return json(403, { ok: false, error: '허용되지 않은 요청입니다.' });
  if (!deps.sendMail) return json(503, { ok: false, error: '알림 신청을 일시적으로 받을 수 없습니다.' });

  const body = await readJson(request);
  if (!body) return json(400, { ok: false, error: '잘못된 요청입니다.' });
  // 허니팟: 사람은 보지 못하는 필드가 채워지면 봇 → 성공처럼 응답하고 아무것도 하지 않는다.
  if (typeof body.website === 'string' && body.website !== '') return json(200, { ok: true, message: GENERIC_OK });

  const email = normalizeEmail(body.email);
  const region = parseRegion(body.region);
  // 대상·혜택 유형은 배열(string[])·쉼표 문자열·'전체' 어느 형태로 와도 된다.
  const target = parseTarget(body.target_group);
  const benefits = parseBenefits(body.benefit_types);
  if (!email) return json(400, { ok: false, error: '이메일 주소를 확인해 주세요.' });
  if (!region || !target) return json(400, { ok: false, error: '지역·대상 값이 올바르지 않습니다.' });
  if (!benefits) return json(400, { ok: false, error: '혜택 유형 값이 올바르지 않습니다.' });

  const now = (deps.now ?? Date.now)();
  const key = await clientKey(request, deps.rateSalt ?? '');
  const day = new Date(now).toISOString().slice(0, 10);
  const ok =
    (await allow(deps.db, 'ip10m', key, LIMITS.perIp10Min, 600, now)) &&
    (await allow(deps.db, 'ipday', key, LIMITS.perIpDay, 86400, now));
  if (!ok) return json(429, { ok: false, error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' }, { 'retry-after': '600' });

  const iso = new Date(now).toISOString();
  const existing = (await deps.db.all<Subscriber>('SELECT * FROM subscribers WHERE email = ?', [email]))[0];
  // 컬럼이 없으면(마이그레이션 전) 혜택 유형은 저장하지 않고 '전체'로 다룬다.
  const withBenefits = await hasBenefitTypesColumn(deps.db);
  const savedBenefits = withBenefits ? benefits : ANY;

  if (existing?.verified) return json(200, { ok: true, message: GENERIC_OK }); // 존재 여부 비노출, 메일 미발송

  if (existing && existing.last_sent_at && now - existing.last_sent_at < LIMITS.resendCooldownMs) {
    return json(200, { ok: true, message: GENERIC_OK }); // 재발송 쿨다운 (메일 폭탄 방지)
  }

  if (!(await allow(deps.db, 'verify-global', day, LIMITS.globalVerifyPerDay, 86400, now))) {
    return json(503, { ok: false, error: '오늘 신청 가능한 인원이 가득 찼습니다. 내일 다시 시도해 주세요.' });
  }

  let sub: Subscriber;
  let created = false;
  if (existing) {
    if (withBenefits) {
      await deps.db.run('UPDATE subscribers SET region = ?, target_group = ?, benefit_types = ? WHERE id = ?', [
        region,
        target,
        savedBenefits,
        existing.id,
      ]);
    } else {
      await deps.db.run('UPDATE subscribers SET region = ?, target_group = ? WHERE id = ?', [region, target, existing.id]);
    }
    sub = { ...existing, region, target_group: target, benefit_types: savedBenefits };
  } else {
    const verifyToken = newToken();
    const unsubToken = newToken();
    const r = withBenefits
      ? await deps.db.run(
          'INSERT OR IGNORE INTO subscribers (email, region, target_group, benefit_types, verified, verify_token, unsubscribe_token, created_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)',
          [email, region, target, savedBenefits, verifyToken, unsubToken, iso],
        )
      : await deps.db.run(
          'INSERT OR IGNORE INTO subscribers (email, region, target_group, verified, verify_token, unsubscribe_token, created_at) VALUES (?, ?, ?, 0, ?, ?, ?)',
          [email, region, target, verifyToken, unsubToken, iso],
        );
    if (r.changes === 0) return json(200, { ok: true, message: GENERIC_OK }); // 동시 중복 신청
    created = true;
    sub = (await deps.db.all<Subscriber>('SELECT * FROM subscribers WHERE email = ?', [email]))[0]!;
  }

  try {
    await deps.sendMail(
      verificationMail({
        to: email,
        siteUrl: deps.siteUrl,
        verifyToken: sub.verify_token,
        unsubToken: sub.unsubscribe_token,
        region,
        target,
        benefitTypes: withBenefits ? savedBenefits : undefined,
      }),
    );
  } catch {
    if (created) await deps.db.run('DELETE FROM subscribers WHERE id = ?', [sub.id]);
    return json(502, { ok: false, error: '인증 메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  }
  await deps.db.run('UPDATE subscribers SET last_sent_at = ? WHERE id = ?', [now, sub.id]);
  return json(200, { ok: true, message: GENERIC_OK });
}

/** GET: 확인 버튼 페이지(메일 보안 스캐너의 자동 GET 으로 구독이 확정되는 것을 막는다). POST: 확정. */
export async function handleVerify(request: Request, deps: SubscribeDeps): Promise<Response> {
  const url = new URL(request.url);
  let token = url.searchParams.get('token');
  if (request.method === 'POST') {
    const form = await request.formData().catch(() => null);
    token = (form?.get('token') as string | null) ?? token;
  } else if (request.method !== 'GET') {
    return page(405, '지원하지 않는 요청', '<p>잘못된 접근입니다.</p>');
  }
  if (!isToken(token)) return page(400, '유효하지 않은 링크', '<p>링크가 올바르지 않습니다. 메일의 링크를 다시 눌러 주세요.</p>');

  if (request.method === 'GET') {
    return page(
      200,
      '마감 알림 신청 완료하기',
      `<p>아래 버튼을 눌러야 신청이 완료됩니다.</p><form method="post" action="/api/verify"><input type="hidden" name="token" value="${token}"><button type="submit">신청 완료</button></form><p class="s">본인이 신청하지 않았다면 이 창을 닫으시면 됩니다.</p>`,
    );
  }

  const now = (deps.now ?? Date.now)();
  const sub = (await deps.db.all<Subscriber>('SELECT * FROM subscribers WHERE verify_token = ?', [token]))[0];
  if (!sub) return page(404, '만료되었거나 없는 링크', '<p>이미 처리되었거나 만료된 링크입니다. 홈에서 다시 신청해 주세요.</p>');
  if (sub.verified) return page(200, '이미 신청이 완료되었습니다', '<p>마감 임박·새 공고가 있는 날에 알림을 보내 드립니다.</p>');
  if (!sub.last_sent_at || now - sub.last_sent_at > LIMITS.verifyTtlMs) {
    return page(410, '링크가 만료되었습니다', '<p>인증 링크는 3일간 유효합니다. 홈에서 다시 신청해 주세요.</p>');
  }
  await deps.db.run('UPDATE subscribers SET verified = 1, verified_at = ? WHERE id = ?', [new Date(now).toISOString(), sub.id]);
  return page(200, '신청이 완료되었습니다 🎉', `<p>${escapeHtml(digestMailFooterNote)}</p>`);
}

/** GET/POST 모두 한 번에 수신거부(원클릭). 행을 삭제해 이메일을 남기지 않는다. */
export async function handleUnsubscribe(request: Request, deps: SubscribeDeps): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return page(405, '지원하지 않는 요청', '<p>잘못된 접근입니다.</p>');
  const token = new URL(request.url).searchParams.get('token');
  if (!isToken(token)) return page(400, '유효하지 않은 링크', '<p>링크가 올바르지 않습니다.</p>');
  await deps.db.run('DELETE FROM subscribers WHERE unsubscribe_token = ?', [token]);
  // 존재 여부와 무관하게 동일 응답 (멱등)
  const done = page(200, '수신거부가 완료되었습니다', '<p>더 이상 알림 메일을 보내지 않으며, 이메일 주소를 삭제했습니다. 다시 받고 싶으면 홈에서 새로 신청해 주세요.</p>');
  return request.method === 'POST' ? new Response(null, { status: 200, headers: NO_STORE }) : done;
}

export async function handleSubscribeApi(request: Request, deps: SubscribeDeps): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (path === '/api/subscribe') return handleSubscribe(request, deps);
  if (path === '/api/verify') return handleVerify(request, deps);
  return handleUnsubscribe(request, deps);
}
