// 구독 테이블 스키마 호환 도우미.
// 0002 마이그레이션(benefit_types) 이전 DB 에서도 신청·조건 변경이 500 으로 깨지지 않게 방어한다.
import type { SubDb } from './types';

/** 한 번 확인한 결과는 DB 객체별로 기억한다. (같은 DB 면 매 요청마다 조회하지 않는다) */
const benefitColumnCache = new WeakMap<object, boolean>();

/** subscribers.benefit_types 컬럼이 있는지. 없으면 경고 로그를 한 번 남기고 false. */
export async function hasBenefitTypesColumn(db: SubDb): Promise<boolean> {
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
