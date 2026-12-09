// 구독 기능 공용 타입. Cloudflare 타입 패키지에 의존하지 않도록 최소 인터페이스만 둔다.
export interface SubDb {
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number }>;
}

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
}
export type MailSender = (msg: MailMessage) => Promise<void>;

export interface Subscriber {
  id: number;
  email: string;
  region: string;
  target_group: string;
  /** 0002 마이그레이션에서 추가. '전체' 또는 BENEFIT_TYPES 쉼표 구분 값. 구버전 행은 없을 수 있다. */
  benefit_types?: string | null;
  verified: number;
  verify_token: string;
  unsubscribe_token: string;
  created_at: string;
  verified_at: string | null;
  last_sent_at: number | null;
  last_notified_on: string | null;
}

/** 최소 D1 형태 (워커 전용 어댑터에서만 사용). */
export interface D1Like {
  prepare(sql: string): {
    bind(...params: unknown[]): {
      all<T>(): Promise<{ results: T[] }>;
      run(): Promise<{ meta: { changes: number } }>;
    };
  };
}

export function d1Db(d1: D1Like): SubDb {
  return {
    async all<T>(sql: string, params: unknown[] = []) {
      return (await d1.prepare(sql).bind(...params).all<T>()).results;
    },
    async run(sql: string, params: unknown[] = []) {
      return { changes: (await d1.prepare(sql).bind(...params).run()).meta.changes };
    },
  };
}
