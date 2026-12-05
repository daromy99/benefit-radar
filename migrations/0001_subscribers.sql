-- 혜택레이더 마감 알림 구독자. 비밀번호·회원가입 없음, 이메일 + 조건만 저장한다.
CREATE TABLE IF NOT EXISTS subscribers (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  email             TEXT    NOT NULL UNIQUE,          -- 소문자·trim 정규화된 주소 (중복 신청 방어)
  region            TEXT    NOT NULL,                 -- '전체' 또는 REGIONS 값
  target_group      TEXT    NOT NULL,                 -- '전체' 또는 AUDIENCES 값
  verified          INTEGER NOT NULL DEFAULT 0,       -- Double Opt-in 완료 여부 (0/1)
  verify_token      TEXT    NOT NULL UNIQUE,
  unsubscribe_token TEXT    NOT NULL UNIQUE,
  created_at        TEXT    NOT NULL,                 -- ISO8601 (UTC)
  verified_at       TEXT,
  last_sent_at      INTEGER,                          -- 인증 메일 마지막 발송 시각(epoch ms)
  last_notified_on  TEXT                              -- 마지막 알림 발송일 (KST YYYY-MM-DD) — 하루 1통 보장
);
CREATE INDEX IF NOT EXISTS idx_subscribers_verified ON subscribers (verified, last_notified_on);

-- 레이트 리밋 카운터 (키는 IP 해시 + 시간 구간). 만료 행은 일일 작업에서 정리한다.
CREATE TABLE IF NOT EXISTS rate_limits (
  key        TEXT    PRIMARY KEY,
  count      INTEGER NOT NULL,
  expires_at INTEGER NOT NULL                          -- epoch ms
);
