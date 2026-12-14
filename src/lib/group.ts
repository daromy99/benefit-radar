// 홈 기본 목록에서 '지역만 다른 같은 사업'을 한 장으로 묶는다 (도배 방지).
// 보수적으로: 시·도 / 시·군·구 접두어, 연도, '모집 공고'류 접미어를 떼어 낸 '핵심 사업명'이
// 글자 단위로 완전히 같을 때만 묶는다. 비슷한 이름(유사도)으로 묶지 않는다.
import type { FilterState, GrantIndexItem } from './filter';
import { getStatus } from './status';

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

// ---------- 지역 표기 (짧은 라벨 · 기관명 중복 제거 · 묶음 요약) ----------

/** 시·도 긴 표기 → 짧은 표기. 위에서부터 적용한다('전남광주통합특별시'를 '광주…' 규칙보다 먼저). */
const PROVINCE_LONG_TO_SHORT: Array<[RegExp, string]> = [
  [/전남광주통합특별시/g, '전남'],
  [/서울특별시/g, '서울'],
  [/부산광역시/g, '부산'],
  [/대구광역시/g, '대구'],
  [/인천광역시/g, '인천'],
  [/광주광역시/g, '광주'],
  [/대전광역시/g, '대전'],
  [/울산광역시/g, '울산'],
  [/세종특별자치시/g, '세종'],
  [/경기도/g, '경기'],
  [/강원특별자치도|강원도/g, '강원'],
  [/충청북도/g, '충북'],
  [/충청남도/g, '충남'],
  [/전북특별자치도|전라북도/g, '전북'],
  [/전라남도/g, '전남'],
  [/경상북도/g, '경북'],
  [/경상남도/g, '경남'],
  [/제주특별자치도/g, '제주'],
];

const SHORT_PROVINCES: readonly string[] = [
  '서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종',
  '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주',
];

/** 문자열 속 시·도 긴 이름을 짧게 바꾼다 ('강원특별자치도' → '강원'). */
export function shortenProvinces(text: string): string {
  return PROVINCE_LONG_TO_SHORT.reduce((s, [re, short]) => s.replace(re, short), text);
}

/** 단일 토큰이 시·도 표기이면 짧은 이름, 아니면 null. */
function provinceToken(token: string): string | null {
  const t = shortenProvinces(token.trim());
  return SHORT_PROVINCES.includes(t) ? t : null;
}

type RegionLike = Pick<GrantIndexItem, 'regions' | 'regionDetail'> & { agency?: string; title?: string };

/** '{시도} {시군구}' 구성요소. 전국이면 national: true. */
function regionParts(item: RegionLike): { national: boolean; province: string; sigungu: string } {
  if (item.regions.includes('전국')) return { national: true, province: '', sigungu: '' };
  const provinces: string[] = [];
  let sigungu = '';
  for (const token of (item.regionDetail ?? '').split(/[\s·,]+/).filter(Boolean)) {
    const p = provinceToken(token);
    if (p) {
      if (!provinces.includes(p)) provinces.push(p);
    } else if (/(시|군|구)$/.test(token)) sigungu = token;
  }
  for (const r of item.regions) {
    const p = provinceToken(r);
    if (p && !provinces.includes(p)) provinces.push(p);
  }
  // 상세 지역에 시·군·구가 없으면 제목의 시·군·구를 쓴다.
  if (!sigungu && item.title) sigungu = localityOf(item.title);
  // 상세 지역에 시·도가 있으면 그것을, 여러 시·도(예: 전남·광주 통합)면 기관명에 든 시·도를 대표로 쓴다.
  let province = provinces[0] ?? '';
  if (provinces.length > 1) {
    const agency = shortenProvinces(item.agency ?? '');
    province = provinces.find((p) => agency.includes(p)) ?? provinces.join('·');
  }
  return { national: false, province, sigungu };
}

/**
 * 카드에 쓰는 짧은 지역 표기 하나.
 * '부산광역시 서구 · 부산 서구' → '부산 서구', 시·도만 있으면 '강원', 전국은 '전국'.
 */
export function shortRegionLabel(item: RegionLike): string {
  const p = regionParts(item);
  if (p.national) return '전국';
  return [p.province, p.sigungu].filter(Boolean).join(' ');
}

/** 기관명이 이미 같은 지역(시·군·구, 없으면 시·도)을 말하고 있으면 true — 지역 라벨을 반복하지 않는다. */
export function regionRepeatsAgency(agency: string, item: RegionLike): boolean {
  const p = regionParts(item);
  if (p.national) return false;
  const a = shortenProvinces(agency).replace(/\s+/g, '');
  // 기관명이 시도명 그 자체(강원특별자치도·경상남도 등)이면 지역 요약과 중복이다.
  if (p.province && a === p.province) return true;
  if (p.sigungu) return a.includes(p.sigungu);
  return p.province !== '' && a.includes(p.province);
}

/** 카드 meta 줄 텍스트: '{agency} · {지역}' (중복이면 agency 만). regionOverride 는 묶음 요약 등 직접 지정할 때. */
export function metaLine(item: Pick<GrantIndexItem, 'agency' | 'regions' | 'regionDetail'> & { title?: string }, regionOverride?: string): string {
  if (!regionOverride && regionRepeatsAgency(item.agency, item)) {
    // 기관명이 시도명뿐이면 '경상남도 · 경남 진주시' 중복 대신 축약 지역만 보여 준다.
    const a = shortenProvinces(item.agency).replace(/\s+/g, '');
    const p = regionParts(item);
    if (p.province && a === p.province) return shortRegionLabel(item);
    return shortenProvinces(item.agency);
  }
  const label = regionOverride ?? shortRegionLabel(item);
  return [shortenProvinces(item.agency), label].filter(Boolean).join(' · ');
}

/** 같은 지역 판별 키 ('부산 서구'). 전국이거나 지역을 확정할 수 없으면 ''. */
function regionKey(item: RegionLike): string {
  const p = regionParts(item);
  if (p.national) return '';
  return [p.province, p.sigungu].filter(Boolean).join(' ');
}

export interface GroupRegionSummary {
  /** '부산 서구 외 1개 지역' — 신청 가능한 지역이 1개 이하이면 대표 지역만. */
  label: string;
  /** 신청 가능하고 지역이 확정된 서로 다른 지역 수 (같은 지역 중복은 하나). */
  validCount: number;
  /** 마감된 공고 수. */
  closedCount: number;
  /** 신청 가능한 전국 공고 수 (지역 수에 넣지 않고 별도 확인). */
  nationalCount: number;
  /** 대표 지역 항목 (신청 가능 지역 중 첫 번째, 없으면 묶음의 첫 항목). */
  rep: GrantIndexItem;
}

/**
 * 묶음 카드 상단 지역 요약. 지역 수는 신청 가능하고 지역이 확정된 서로 다른 지역만 센다.
 * 마감됨·전국은 closedCount·nationalCount 로 따로 센다 (항목 자체는 지우지 않는다).
 */
export function groupRegionSummary(group: GrantIndexItem[], today: string): GroupRegionSummary {
  const seen = new Set<string>();
  const valid: GrantIndexItem[] = [];
  let closedCount = 0;
  let nationalCount = 0;
  for (const g of group) {
    if (getStatus(g.period, today) === 'closed') {
      closedCount++;
      continue;
    }
    if (g.regions.includes('전국')) {
      nationalCount++;
      continue;
    }
    const key = regionKey(g);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    valid.push(g);
  }
  const rep = valid[0] ?? group[0];
  const repLabel = shortRegionLabel(rep) || '지역 확인';
  const base = valid.length >= 2 ? `${repLabel} 외 ${valid.length - 1}개 지역` : repLabel;
  const label = [base, closedCount > 0 ? `마감 ${closedCount}건` : '', nationalCount > 0 ? `전국 별도 ${nationalCount}건` : '']
    .filter(Boolean)
    .join(' · ');
  return { label, validCount: valid.length, closedCount, nationalCount, rep };
}

/** 묶음 펼침 버튼 문구: '신청 가능 3개 지역 · 마감 1건 · 전국 별도 확인 2건'. */
export function groupToggleLabel(s: Pick<GroupRegionSummary, 'validCount' | 'closedCount' | 'nationalCount'> & { rep?: GrantIndexItem }): string {
  return [
    s.validCount === 1 && s.rep ? `신청 가능: ${shortRegionLabel(s.rep)}` : `신청 가능 ${s.validCount}개 지역`,
    s.closedCount > 0 ? `마감 ${s.closedCount}건` : '',
    s.nationalCount > 0 ? `전국 별도 확인 ${s.nationalCount}건` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** 묶음 카드 meta 줄. 기관명이 이미 대표 지역을 말하면 기관명을 반복하지 않고 지역 요약만 쓴다. */
export function groupMetaLine(item: GrantIndexItem, group: GrantIndexItem[], today: string): string {
  const s = groupRegionSummary(group, today);
  if (regionRepeatsAgency(item.agency, s.rep)) return s.validCount >= 2 ? s.label : item.agency;
  return metaLine(item, s.label);
}

export type GroupItemKind = 'normal' | 'national' | 'closed';

/**
 * 펼침 목록 순서: 일반 → 전국(별도 확인) → 마감됨(맨 아래). 같은 구간 안에서는 원래 순서.
 * 같은 지역(시·도+시·군·구)이 두 번 나오면 먼저 나온 행만 남긴다 (전국 항목은 그대로).
 */
export function orderGroupItems<T extends GrantIndexItem>(group: T[], today: string): Array<{ item: T; kind: GroupItemKind }> {
  const rank: Record<GroupItemKind, number> = { normal: 0, national: 1, closed: 2 };
  const seen = new Set<string>();
  return group
    .map((item, i) => {
      const kind: GroupItemKind =
        getStatus(item.period, today) === 'closed' ? 'closed' : item.regions.includes('전국') ? 'national' : 'normal';
      return { item, kind, i };
    })
    .sort((a, b) => rank[a.kind] - rank[b.kind] || a.i - b.i)
    .filter(({ item, kind }) => {
      if (kind === 'national') return true;
      const key = regionKey(item);
      if (!key) return true;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(({ item, kind }) => ({ item, kind }));
}
