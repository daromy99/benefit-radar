// 홈 기본 목록에서 '지역만 다른 같은 사업'을 한 장으로 묶는다 (도배 방지).
// 보수적으로: 시·도 / 시·군·구 접두어, 연도, '모집 공고'류 접미어를 떼어 낸 '핵심 사업명'이
// 글자 단위로 완전히 같을 때만 묶는다. 비슷한 이름(유사도)으로 묶지 않는다.
import type { FilterState, GrantIndexItem } from './filter';

/** 시·도 이름 (접두어로만 떼어 낸다). */
const PROVINCE =
  /^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주|충청북|충청남|전라북|전라남|경상북|경상남|전남광주|광주전남)(특별시|광역시|특별자치시|특별자치도|도)?(의|형)?$/;

/**
 * 시·군·구 이름 (접두어·괄호 안에서만 뗀다. 예: 강릉시, 화순군, 강서구, 북구).
 * '다자녀가구' 같은 일반 명사와 헷갈리지 않게 실제 지명 길이(4자 이하)만 인정한다.
 */
const MUNICIPALITY = /^(?:[가-힣]{1,3}(?:시|군|구)|[남북동서중]구)$/;

/** 연도 표기. */
const YEAR = /20\d{2}\s*년도?|\b20\d{2}\b/g;

/** 핵심 사업명 뒤에 붙는 일반 접미어 — 뒤에서부터 반복해서 떼어 낸다. */
const CORE_SUFFIXES = [
  '모집공고', '신청공고', '모집계획공고', '공모계획공고', '시행공고', '변경공고', '수정공고', '정정공고',
  '대상자모집', '참여자모집', '참여기업모집', '입주기업모집', '기업모집', '가구모집', '추가모집',
  '대상자', '참여자', '신청자', '모집자', '참여기업', '입주기업', '수혜기업', '모집', '공고', '공모', '공모계획',
  '모집계획', '시행계획', '시행', '신청', '안내', '계획', '변경', '수정', '정정', '추가', '연장',
  '재공고', '선정', '공지', '알림', '상시', '하반기', '상반기', '분기', '지원사업', '사업', '지원',
];

/** 사업명 뒤에 붙는 일반 접미어 (토큰 단위로 떼어 낼 때). */
const TRAILING_NOISE = new Set(CORE_SUFFIXES);

/** 핵심 사업명이 이보다 짧으면(=너무 일반적) 묶지 않는다. */
const MIN_CORE_LENGTH = 4;

function stripToken(token: string): string {
  return token.replace(/[^0-9a-z가-힣]/gi, '');
}

/**
 * 같은 사업을 가리키는 '핵심 사업명'. 해당 없으면 ''.
 * 예: '[강원] 강릉시 2027년 청년어촌정착지원 사업 모집 공고' → '청년어촌정착지원'
 */
export function coreBusinessTitle(title: string, regionDetail?: string | null): string {
  let text = title.normalize('NFC');
  // [강원] · (마포구) 처럼 지역 이름만 든 괄호는 지운다. [도봉구청년창업센터] 같은 기관명은 남긴다.
  text = text.replace(/[[(]\s*([^\])]+?)\s*[\])]/g, (whole, inner: string) => {
    const token = inner.trim();
    return PROVINCE.test(token) || MUNICIPALITY.test(token) ? ' ' : whole;
  });
  text = text.replace(YEAR, ' ');

  const detail = regionDetail ? stripToken(regionDetail) : '';
  const kept: string[] = [];
  text
    .split(/[\s·,./「」『』<>]+/)
    .forEach((raw) => {
      const token = stripToken(raw);
      if (!token) return;
      // 접두어의 시·도 / 시·군·구 (예: '[강원] 강릉시 …', '화순군 청년하우스')
      if (kept.length === 0 && (PROVINCE.test(token) || MUNICIPALITY.test(token))) return;
      // 데이터에 적힌 상세 지역명 (예: regionDetail='마포구')
      if (detail && token === detail) return;
      kept.push(token);
    });

  while (kept.length > 1 && TRAILING_NOISE.has(kept[kept.length - 1])) kept.pop();
  // '청년어촌정착지원사업' 처럼 접미어가 한 토큰에 붙어 있는 경우도 같은 핵심명이 되도록
  // 글자 단위로도 접미어를 떼어 낸다 (핵심명이 4자 아래로 줄어들지 않을 때만).
  let core = kept.join('');
  for (let changed = true; changed; ) {
    changed = false;
    for (const suffix of CORE_SUFFIXES) {
      if (core.length - suffix.length >= MIN_CORE_LENGTH && core.endsWith(suffix)) {
        core = core.slice(0, -suffix.length);
        changed = true;
        break;
      }
    }
  }
  return core;
}

/**
 * 제목에서 읽어 낸 시·군·구 이름 (예: '[강원] 강릉시 …' → '강릉시'). 없으면 ''.
 * 지역만 다른 공고가 목록에서 서로 구분되게 하는 데 쓴다.
 */
export function localityOf(title: string): string {
  const text = title.normalize('NFC').replace(/[[(]\s*([^\])]+?)\s*[\])]/g, (whole, inner: string) => {
    const token = inner.trim();
    return PROVINCE.test(token) || MUNICIPALITY.test(token) ? ' ' : whole;
  });
  for (const raw of text.split(/[\s·,./「」『』<>]+/)) {
    const token = stripToken(raw);
    if (!token) continue;
    if (PROVINCE.test(token)) continue;
    return MUNICIPALITY.test(token) ? token : '';
  }
  return '';
}

export interface GrantRow<T extends GrantIndexItem = GrantIndexItem> {
  /** 대표 카드 (정렬상 가장 먼저 오는 공고). */
  item: T;
  /** 같은 사업으로 묶인 공고 전체. 묶이지 않았으면 [item] 하나. */
  group: T[];
}

/**
 * 정렬된 목록을 카드 줄로 바꾼다. 처음 나온 공고가 대표가 되고, 뒤에 나온 같은 사업은 그 뒤로 들어간다.
 * (지역 필터·검색어가 있는 목록에서는 이 함수를 쓰지 않는다 — groupRows 호출 쪽에서 판단.)
 */
export function groupRows<T extends GrantIndexItem>(items: T[], regionDetailOf?: (it: T) => string | null): GrantRow<T>[] {
  const rows: GrantRow<T>[] = [];
  const byCore = new Map<string, GrantRow<T>>();
  for (const item of items) {
    const core = coreBusinessTitle(item.title, regionDetailOf ? regionDetailOf(item) : item.regionDetail);
    if (core.length < MIN_CORE_LENGTH) {
      rows.push({ item, group: [item] });
      continue;
    }
    const found = byCore.get(core);
    if (found) {
      found.group.push(item);
      continue;
    }
    const row: GrantRow<T> = { item, group: [item] };
    byCore.set(core, row);
    rows.push(row);
  }
  return rows;
}

/**
 * 이 목록에서 지역 묶기를 할지. 홈 기본 목록(지역 필터·검색어가 없을 때)에서만 묶는다.
 * 지역이나 검색어를 고르셨다면 그 공고를 하나씩 보여 주는 게 맞다.
 */
export function shouldGroup(state: FilterState): boolean {
  return !state.q.trim() && state.regions.length === 0;
}

const fmt = (n: number) => n.toLocaleString('ko-KR');

/**
 * 홈 목록 상단 건수 문구. 묶음으로 카드 수가 줄었으면 사업 수를 병기한다.
 * 예: '총 11,334건 (9,085개 사업으로 묶음)' / '총 11,334건'
 */
export function listCountLabel(grants: number, groups: number): string {
  return groups < grants ? `총 ${fmt(grants)}건 (${fmt(groups)}개 사업으로 묶음)` : `총 ${fmt(grants)}건`;
}

/** '더 보기' 버튼 문구. 묶음 모드에서는 사업 단위로 센다. */
export function moreLabel(remaining: number, grouped: boolean): string {
  return `더 보기 (${fmt(Math.max(remaining, 0))}개${grouped ? ' 사업' : ''} 남음)`;
}

/**
 * 묶음 카드의 대표 제목: 앞머리 지역 접두어([강원], (마포구), 강릉시 …)만 뗀다.
 * 기관명 괄호는 남기고, 결과가 4자 미만이거나 달라지지 않으면 원제목을 쓴다.
 */
export function groupDisplayTitle(title: string, regionDetail?: string | null): string {
  const original = title.normalize('NFC').trim();
  let text = original;
  const detail = regionDetail ? stripToken(regionDetail) : '';
  const isRegion = (t: string) => PROVINCE.test(t) || MUNICIPALITY.test(t) || (detail !== '' && t === detail);
  for (let changed = true; changed; ) {
    changed = false;
    const br = /^[[(]\s*([^\])]+?)\s*[\])]\s*/.exec(text);
    if (br && isRegion(stripToken(br[1]))) {
      text = text.slice(br[0].length);
      changed = true;
      continue;
    }
    const tok = /^(\S+)\s+/.exec(text);
    if (tok && isRegion(stripToken(tok[1]))) {
      text = text.slice(tok[0].length);
      changed = true;
    }
  }
  text = text.trim();
  return text.length < 4 || text === original ? title : text;
}
