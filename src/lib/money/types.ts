// 공통 저장소 타입. 모든 데이터는 이용자 브라우저(localStorage)에만 있다 — 서버로 보내는 코드는 두지 않는다.

export const SCHEMA_VERSION = 1;

export const LEAK_KINDS = ['mobile', 'internet', 'ott', 'rental'] as const;
export type LeakKind = (typeof LEAK_KINDS)[number];

interface ItemBase {
  id: string;
  name: string;
  memo: string;
  /** ISO8601 (UTC) */
  createdAt: string;
  updatedAt: string;
}

/** 1단계 「새는돈 캘린더」: 할인·약정·무료체험·계약이 끝나는 항목. */
export interface MoneyItem extends ItemBase {
  type: 'money';
  kind: LeakKind;
  /** 종료/확인 예정일 (YYYY-MM-DD) */
  endDate: string;
  /** 월 요금(원). 모르면 null — 저장은 되고 '확인 필요' 로 표시한다. */
  currentFee: number | null;
  afterFee: number | null;
}

/** 2단계 「살까말까」용 자리. 아직 화면에는 없고, 저장·백업·복원에서 잃어버리지 않게만 다룬다. */
export interface HoldItem extends ItemBase {
  type: 'hold';
  price: number | null;
  /** 다시 생각해 볼 날 (YYYY-MM-DD) */
  decideOn: string;
}

export interface StoreData {
  schemaVersion: typeof SCHEMA_VERSION;
  items: MoneyItem[];
  holds: HoldItem[];
}

export function emptyStore(): StoreData {
  return { schemaVersion: SCHEMA_VERSION, items: [], holds: [] };
}
