// 일일 알림 발송 (sync-grants 후속). 사용:
//   tsx scripts/notify.ts [--dry-run] [--subscribers=파일.json] [--max=240]
// 실발송: BREVO_API_KEY + D1 접근 정보(CLOUDFLARE_ACCOUNT_ID/CLOUDFLARE_API_TOKEN/D1_DATABASE_ID) 필요.
// --dry-run: 메일 발송·DB 쓰기 없이 누구에게 무엇이 갈지 출력한다. 시크릿 없이도 동작한다.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { addDays, todayKST } from '../src/lib/date';
import type { Grant } from '../src/lib/schema';
import { createBrevoSender } from '../src/lib/subscribe/brevo';
import { buildDigest } from '../src/lib/subscribe/digest';
import { DEFAULT_SITE_URL, digestMail } from '../src/lib/subscribe/mail';
import { purgeExpired } from '../src/lib/subscribe/ratelimit';
import { ANY } from '../src/lib/subscribe/selection';
import type { MailSender, SubDb, Subscriber } from '../src/lib/subscribe/types';
import { maskEmail } from '../src/lib/subscribe/validate';
import { createD1Rest } from './lib/d1-rest';
import { readGrants } from './lib/store';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** Brevo 무료 일 300통 중 인증 메일(최대 60통) 몫을 남긴다. */
export const DEFAULT_MAX_PER_RUN = 240;
const UNVERIFIED_TTL_DAYS = 3;

export interface NotifyOptions {
  dryRun: boolean;
  today: string;
  siteUrl: string;
  grants: Grant[];
  maxPerRun: number;
  /** 실발송 시 DB (dry-run + 파일 구독자면 null) */
  db: SubDb | null;
  /** dry-run 에서 DB 대신 쓰는 구독자 목록 */
  fileSubscribers?: Subscriber[];
  sendMail: MailSender | null;
  sleep?: (ms: number) => Promise<void>;
  log: (m: string) => void;
}

export interface NotifyResult {
  eligible: number;
  withContent: number;
  sent: number;
  failed: number;
  deferred: number;
  wouldSend: number;
}

export async function runNotify(o: NotifyOptions): Promise<NotifyResult> {
  const res: NotifyResult = { eligible: 0, withContent: 0, sent: 0, failed: 0, deferred: 0, wouldSend: 0 };
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  let subs: Subscriber[];
  if (o.fileSubscribers) subs = o.fileSubscribers;
  else if (o.db) {
    subs = await o.db.all<Subscriber>('SELECT * FROM subscribers WHERE verified = 1 ORDER BY id');
  } else subs = [];
  // 하루 1통: 오늘 이미 받은 사람은 제외 (재실행해도 중복 발송 없음)
  subs = subs.filter((s) => s.verified === 1 && s.last_notified_on !== o.today);
  res.eligible = subs.length;

  for (const sub of subs) {
    const digest = buildDigest(sub, o.grants, o.today);
    if (!digest) continue;
    res.withContent++;
    if (res.sent + res.wouldSend >= o.maxPerRun) {
      res.deferred++;
      continue;
    }
    const mail = digestMail({
      to: sub.email,
      siteUrl: o.siteUrl,
      unsubToken: sub.unsubscribe_token,
      region: sub.region,
      target: sub.target_group,
      benefitTypes: sub.benefit_types ?? ANY,
      digest,
      today: o.today,
      consentDate: sub.verified_at?.slice(0, 10) ?? null,
    });
    if (o.dryRun) {
      res.wouldSend++;
      o.log(`[dry-run] ${maskEmail(sub.email)} (${sub.region}/${sub.target_group}/${sub.benefit_types ?? ANY}) ← ${mail.subject}`);
      continue;
    }
    try {
      await o.sendMail!(mail);
    } catch (e) {
      res.failed++;
      o.log(`[notify] 발송 실패 ${maskEmail(sub.email)}: ${(e as Error).message}`);
      if ((e as { status?: number }).status === 401 || (e as { status?: number }).status === 403) {
        o.log('[notify] Brevo 인증 오류 — 남은 발송을 중단합니다.');
        break;
      }
      continue;
    }
    res.sent++;
    // 발송 성공 직후 기록: 중간에 실패해도 이미 보낸 사람에게 재발송하지 않는다.
    await o.db!.run('UPDATE subscribers SET last_notified_on = ? WHERE id = ?', [o.today, sub.id]);
    await sleep(120);
  }

  if (!o.dryRun && o.db) {
    // 정리: 인증 안 된 오래된 신청, 만료된 레이트 리밋 카운터
    const cutoff = addDays(o.today, -UNVERIFIED_TTL_DAYS);
    await o.db.run('DELETE FROM subscribers WHERE verified = 0 AND created_at < ?', [cutoff]);
    await purgeExpired(o.db, Date.now());
  }
  o.log(
    `[notify] 대상 ${res.eligible}명 · 내용 있음 ${res.withContent}명 · ` +
      (o.dryRun ? `발송 예정 ${res.wouldSend}통 (dry-run)` : `발송 ${res.sent}통 · 실패 ${res.failed}통`) +
      (res.deferred ? ` · 일일 상한으로 이월 ${res.deferred}명` : ''),
  );
  return res;
}

function parseArgs(argv: string[]) {
  const get = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  return { dryRun: argv.includes('--dry-run'), subscribers: get('subscribers'), max: Number(get('max')) || undefined };
}

export async function main(argv: string[], env: Record<string, string | undefined>): Promise<number> {
  const args = parseArgs(argv);
  const log = (m: string) => console.log(m);
  const siteUrl = (env.PUBLIC_SITE_URL || DEFAULT_SITE_URL).replace(/\/$/, '');
  const grants = readGrants(join(ROOT, 'src/content/grants'));
  const today = todayKST();
  const base = { today, siteUrl, grants, maxPerRun: args.max ?? DEFAULT_MAX_PER_RUN, log };

  const d1 =
    env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN && env.D1_DATABASE_ID
      ? createD1Rest({ accountId: env.CLOUDFLARE_ACCOUNT_ID, apiToken: env.CLOUDFLARE_API_TOKEN, databaseId: env.D1_DATABASE_ID })
      : null;

  if (args.dryRun) {
    let fileSubscribers: Subscriber[] | undefined;
    let db: SubDb | null = null;
    if (args.subscribers) fileSubscribers = JSON.parse(readFileSync(resolve(args.subscribers), 'utf8')) as Subscriber[];
    else if (d1) db = d1;
    else {
      log('[notify] D1 접근 정보가 없어 샘플 구독자(scripts/fixtures/sample-subscribers.json)로 점검합니다.');
      fileSubscribers = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/sample-subscribers.json'), 'utf8')) as Subscriber[];
    }
    await runNotify({ ...base, dryRun: true, db, fileSubscribers, sendMail: null });
    return 0;
  }

  if (!env.BREVO_API_KEY || !(env.BREVO_SENDER_EMAIL || '').includes('@')) {
    log('::notice::BREVO_API_KEY / BREVO_SENDER_EMAIL 미등록 → 알림 발송을 건너뜁니다.');
    return 0;
  }
  if (!d1) {
    log('::notice::CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN / D1_DATABASE_ID 미등록 → 알림 발송을 건너뜁니다.');
    return 0;
  }
  const sendMail = createBrevoSender({ apiKey: env.BREVO_API_KEY, senderEmail: env.BREVO_SENDER_EMAIL! });
  const r = await runNotify({ ...base, dryRun: false, db: d1, sendMail });
  // 전부 실패했을 때만 비정상 종료 (일부 실패는 다음 날 재시도 대상으로 남는다)
  return r.sent === 0 && r.failed > 0 ? 1 : 0;
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  main(process.argv.slice(2), process.env).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`[notify] 치명적 오류: ${(e as Error).message}`);
      process.exit(1);
    },
  );
}
