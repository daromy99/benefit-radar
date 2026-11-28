// 중복 '그룹화'만 수행한다 (삭제·병합 금지, 엣지케이스 #6).
import type { Region } from '../../src/lib/schema';

const YEAR_RE = /20\d{2}\s*년도?/g;
const REGION_TOKEN =
  /^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주|충청북|충청남|전라북|전라남|경상북|경상남)(특별시|광역시|특별자치시|특별자치도|도|시)?(의|형)?$/;

/** 연도·괄호·특수문자·공백 제거한 비교용 제목. */
export function normalizeTitle(title: string): string {
  return title
    .normalize('NFC')
    .replace(YEAR_RE, ' ')
    .toLowerCase()
    .replace(/[^0-9a-z가-힣]/g, '');
}

/**
 * groupKey: 같은 사업 유형(지역만 다른 공고)을 묶는 키.
 * 연도와 지역명(시·도, 시군구)을 제목에서 떼어낸 뒤 정규화한다.
 */
export function groupKey(title: string, ctx: { regionDetail?: string | null; regions?: Region[] } = {}): string {
  const tokens = title
    .normalize('NFC')
    .replace(YEAR_RE, ' ')
    .split(/[\s()[\]「」『』<>·,]+/)
    .filter(Boolean)
    .filter((tok) => !REGION_TOKEN.test(tok) && tok !== ctx.regionDetail);
  const key = normalizeTitle(tokens.join(' '));
  return key || normalizeTitle(title);
}

/** seriesKey: 제목에 연도가 있을 때만(연도별 반복 사업) 연도 제거 키를 만든다. */
export function seriesKey(title: string, source: string): string | null {
  if (!/20\d{2}\s*년/.test(title)) return null;
  return `${source}:${normalizeTitle(title)}`;
}
