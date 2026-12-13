// 지역·대상 허브 페이지(/regions, /targets) 순수 모듈 (astro:content 비의존 — vitest 대상).
import { AUDIENCES, BENEFIT_TYPES, type Audience, type BenefitType, type Region } from './constants';
import { sortGrants, type GrantIndexItem } from './filter';
import { AUDIENCE_LABELS, BENEFIT_LABELS } from './labels';
import { REGION_CODES } from './mcp/regions';
import { getStatus } from './status';

export const HUB_LIST_LIMIT = 120;
export const HUB_TOP_CITIES = 5;
export const HUB_TOP_REGIONS = 8;

export type Province = Exclude<Region, '전국'>;

export interface RegionHub {
  kind: 'province';
  slug: string;
  name: Province;
  /** 제목·본문용 정식 명칭 (예: 경기도) */
  label: string;
  /** 확인 가능한 행정 사실 1문장 (외부 통계·인구·예산 금지) */
  fact: string;
}
export interface CityHub {
  kind: 'city';
  slug: string;
  name: string;
  parent: Province;
}
export interface TargetHub {
  kind: 'target';
  slug: Audience;
  audience: Audience;
  name: string;
  headline: string;
  description: string;
  intro: string;
}
export type Hub = RegionHub | CityHub | TargetHub;

const PROVINCES: Array<[Province, string, string]> = [
  ['서울', '서울특별시', '서울특별시는 25개 자치구로 이루어진 대한민국의 수도입니다.'],
  ['경기', '경기도', '경기도는 수원·성남·고양 등 31개 시·군으로 이루어진 수도권의 광역자치단체입니다.'],
  ['인천', '인천광역시', '인천광역시는 8개 구와 2개 군(강화·옹진)으로 이루어진 수도권의 광역시입니다.'],
  ['부산', '부산광역시', '부산광역시는 15개 구와 1개 군(기장)으로 이루어진 광역시입니다.'],
  ['대구', '대구광역시', '대구광역시는 7개 구와 1개 군(달성)으로 이루어진 광역시입니다.'],
  ['대전', '대전광역시', '대전광역시는 동·중·서·유성·대덕 5개 구로 이루어진 광역시입니다.'],
  ['광주', '광주광역시', '광주광역시는 동·서·남·북·광산 5개 구로 이루어진 광역시입니다. 경기도 광주시와는 다른 지역입니다.'],
  ['울산', '울산광역시', '울산광역시는 4개 구와 1개 군(울주)으로 이루어진 광역시입니다.'],
  ['세종', '세종특별자치시', '세종특별자치시는 기초자치단체 없이 단일 행정구역으로 운영되는 특별자치시입니다.'],
  ['강원', '강원특별자치도', '강원특별자치도는 7개 시와 11개 군, 모두 18개 시·군으로 이루어져 있습니다.'],
  ['충북', '충청북도', '충청북도는 3개 시와 8개 군, 모두 11개 시·군으로 이루어져 있습니다.'],
  ['충남', '충청남도', '충청남도는 8개 시와 7개 군, 모두 15개 시·군으로 이루어져 있습니다.'],
  ['전북', '전북특별자치도', '전북특별자치도는 6개 시와 8개 군, 모두 14개 시·군으로 이루어져 있습니다.'],
  ['전남', '전라남도', '전라남도는 5개 시와 17개 군, 모두 22개 시·군으로 이루어져 있습니다.'],
  ['경북', '경상북도', '경상북도는 10개 시와 12개 군, 모두 22개 시·군으로 이루어져 있습니다.'],
  ['경남', '경상남도', '경상남도는 8개 시와 10개 군, 모두 18개 시·군으로 이루어져 있습니다.'],
  ['제주', '제주특별자치도', '제주특별자치도는 제주시·서귀포시 2개 행정시로 이루어진 특별자치도입니다.'],
];

export const REGION_HUBS: RegionHub[] = PROVINCES.map(([name, label, fact]) => ({
  kind: 'province',
  slug: REGION_CODES[name],
  name,
  label,
  fact,
}));

const CITIES: Array<[string, string, Province]> = [
  ['화성시', 'hwaseong', '경기'],
  ['수원시', 'suwon', '경기'],
  ['용인시', 'yongin', '경기'],
  ['성남시', 'seongnam', '경기'],
  ['고양시', 'goyang', '경기'],
  ['부천시', 'bucheon', '경기'],
  ['안산시', 'ansan', '경기'],
  ['안양시', 'anyang', '경기'],
  ['평택시', 'pyeongtaek', '경기'],
  ['시흥시', 'siheung', '경기'],
  ['파주시', 'paju', '경기'],
  ['김포시', 'gimpo', '경기'],
  ['남양주시', 'namyangju', '경기'],
  ['창원시', 'changwon', '경남'],
  ['김해시', 'gimhae', '경남'],
  ['청주시', 'cheongju', '충북'],
  ['천안시', 'cheonan', '충남'],
  ['아산시', 'asan', '충남'],
  ['전주시', 'jeonju', '전북'],
  ['포항시', 'pohang', '경북'],
  ['원주시', 'wonju', '강원'],
];

export const CITY_HUBS: CityHub[] = CITIES.map(([name, slug, parent]) => ({ kind: 'city', slug, name, parent }));

const TARGETS: Array<[Audience, string, string]> = [
  ['parent', '다자녀·출산·육아 지원금 총정리', '임신·출산, 영유아 양육, 다자녀 가구, 학부모를 대상으로 하는 지원사업을 모았습니다.'],
  ['business', '소상공인·개인사업자 지원금 총정리', '운영 자금, 경영 안정, 고용·임대료 부담 완화 등 사업자를 대상으로 하는 공고를 모았습니다.'],
  ['senior', '어르신·시니어 지원금 총정리', '노후 소득, 돌봄, 건강, 일자리 등 어르신을 대상으로 하는 공고를 모았습니다.'],
  ['youth', '청년 지원금 총정리', '주거, 일자리, 자산 형성, 교육 등 청년을 대상으로 하는 공고를 모았습니다.'],
  ['founder', '창업 지원금·사업화 지원 총정리', '사업화 자금, 공간, 교육 등 예비창업자를 대상으로 하는 공고를 모았습니다.'],
  ['worker', '직장인·구직자 지원금 총정리', '재직자 교육, 고용 안정, 구직 활동 등 직장인을 대상으로 하는 공고를 모았습니다.'],
];

export const TARGET_HUBS: TargetHub[] = TARGETS.map(([audience, headline, intro]) => ({
  kind: 'target',
  slug: audience,
  audience,
  name: AUDIENCE_LABELS[audience],
  headline,
  description: `${AUDIENCE_LABELS[audience]} 대상 지원금·지원사업 모음`,
  intro,
}));

export const TARGET_GUIDE_CATEGORIES: Record<Audience, readonly string[]> = {
  youth: ['청년'],
  parent: ['가족·다자녀', '출산·육아'],
  business: ['소상공인·자영업'],
  founder: ['소상공인·자영업'],
  senior: ['어르신·돌봄'],
  worker: ['근로·고용'],
};

// ---------- 조회 ----------
export function regionHubBySlug(slug: string): RegionHub | undefined {
  return REGION_HUBS.find((h) => h.slug === slug);
}
export function regionHubByName(name: string): RegionHub | undefined {
  return REGION_HUBS.find((h) => h.name === name);
}
export function cityHubByName(name: string | null | undefined): CityHub | undefined {
  return name ? CITY_HUBS.find((h) => h.name === name) : undefined;
}
export function targetHubByAudience(a: string): TargetHub | undefined {
  return TARGET_HUBS.find((h) => h.audience === a);
}
export function hubPath(hub: Hub): string {
  return hub.kind === 'target' ? `/targets/${hub.slug}` : `/regions/${hub.slug}`;
}
export function hubName(hub: Hub): string {
  return hub.kind === 'province' ? hub.label : hub.name;
}
export function provinceLabel(p: Province): string {
  return REGION_HUBS.find((h) => h.name === p)!.label;
}
/**
 * 특정 지역 전용 가이드 — slug → 그 지역 이름.
 * 지역 허브 페이지에서는 해당 지역(또는 그 상위 시·도)에서만 노출한다.
 * 지역 전용 가이드를 새로 추가하면 여기에도 넣는다.
 */
export const GUIDE_REGION_SCOPE: Record<string, string> = {
  'suwon-city-safety-insurance-guide': '수원시',
  'yeoncheon-citizen-safety-insurance': '연천군',
};

/** 가이드가 이 지역 허브에 어울리는가 (지역 전용 가이드는 그 지역·상위 시·도에서만). */
export function guideMatchesRegion(slug: string, regionName: string, parentName?: string): boolean {
  const scope = GUIDE_REGION_SCOPE[slug];
  if (!scope) return true;
  if (scope === regionName || scope === parentName) return true;
  // '경기도'(label)와 '경기'(name)를 같이 받아 준다.
  const province = REGION_HUBS.find((h) => h.name === regionName || h.label === regionName)?.name ?? regionName;
  const city = CITY_HUBS.find((c) => c.name === scope);
  return !!city && city.parent === province;
}

/** 같은 시·도의 다른 시·군 허브 (정의 순서로 이어 붙여 최대 n개). */
export function siblingCities(city: CityHub, n = 6): CityHub[] {
  const same = CITY_HUBS.filter((c) => c.parent === city.parent);
  const i = same.findIndex((c) => c.slug === city.slug);
  return [...same.slice(i + 1), ...same.slice(0, i)].slice(0, n);
}

// ---------- 매칭 (items 는 isListed 로 이미 걸러진 목록) ----------
export function matchGrantsForRegion<T extends GrantIndexItem>(items: T[], region: Province): T[] {
  return items.filter((g) => g.regions.includes(region));
}
export function matchGrantsForCity<T extends GrantIndexItem>(items: T[], city: Pick<CityHub, 'name' | 'parent'>): T[] {
  return items.filter((g) => {
    if (g.regionDetail === city.name) return true;
    if (!g.title.includes(city.name) && !g.agency.includes(city.name)) return false;
    // 동명 충돌 방지: 부모 시·도 공고이거나 전국 단독 공고일 때만.
    return g.regions.includes(city.parent) || (g.regions.length === 1 && g.regions[0] === '전국');
  });
}
export function matchGrantsForTarget<T extends GrantIndexItem>(items: T[], audience: Audience): T[] {
  return items.filter((g) => g.audiences.includes(audience));
}
export function matchGrantsForHub<T extends GrantIndexItem>(items: T[], hub: Hub): T[] {
  if (hub.kind === 'province') return matchGrantsForRegion(items, hub.name);
  if (hub.kind === 'city') return matchGrantsForCity(items, hub);
  return matchGrantsForTarget(items, hub.audience);
}

/** 정렬 후 최대 HUB_LIST_LIMIT 개. */
export function limitHubList<T extends GrantIndexItem>(items: T[], today: string, limit = HUB_LIST_LIMIT): { shown: T[]; total: number } {
  return { shown: sortGrants(items, today).slice(0, limit), total: items.length };
}

// ---------- 통계 ----------
export interface HubStats {
  total: number;
  audiences: Record<Audience, number>;
  benefitTypes: Record<BenefitType, number>;
  /** regionDetail 집계 상위 N (건수 내림차순, 동률은 이름순) */
  cities: Array<{ name: string; count: number }>;
  /** 시·도 집계 ('전국' 제외, 건수 내림차순) */
  regions: Array<{ region: Province; count: number }>;
  nationwide: number;
  closing: number;
  noApply: number;
}

function ranked<K extends string>(m: Map<K, number>, n: number): Array<[K, number]> {
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko')).slice(0, n);
}

export function hubStats(items: GrantIndexItem[], today: string): HubStats {
  const audiences = Object.fromEntries(AUDIENCES.map((a) => [a, 0])) as Record<Audience, number>;
  const benefitTypes = Object.fromEntries(BENEFIT_TYPES.map((b) => [b, 0])) as Record<BenefitType, number>;
  const cities = new Map<string, number>();
  const regions = new Map<Province, number>();
  let nationwide = 0;
  let closing = 0;
  let noApply = 0;
  for (const g of items) {
    for (const a of new Set(g.audiences)) audiences[a]++;
    for (const b of new Set(g.benefitTypes)) benefitTypes[b]++;
    if (g.regionDetail) cities.set(g.regionDetail, (cities.get(g.regionDetail) ?? 0) + 1);
    for (const r of new Set(g.regions)) {
      if (r === '전국') nationwide++;
      else regions.set(r, (regions.get(r) ?? 0) + 1);
    }
    if (getStatus(g.period, today) === 'closing') closing++;
    if (g.period.noApply) noApply++;
  }
  return {
    total: items.length,
    audiences,
    benefitTypes,
    cities: ranked(cities, HUB_TOP_CITIES).map(([name, count]) => ({ name, count })),
    regions: ranked(regions, 17).map(([region, count]) => ({ region, count })),
    nationwide,
    closing,
    noApply,
  };
}

/** 0건 제외, 건수 내림차순. */
export function audienceRows(stats: HubStats): Array<{ audience: Audience; label: string; count: number }> {
  return AUDIENCES.map((a) => ({ audience: a, label: AUDIENCE_LABELS[a], count: stats.audiences[a] }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count);
}
export function benefitRows(stats: HubStats): Array<{ type: BenefitType; label: string; count: number }> {
  return BENEFIT_TYPES.map((t) => ({ type: t, label: BENEFIT_LABELS[t], count: stats.benefitTypes[t] }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count);
}

// ---------- 문구 ----------
export const fmt = (n: number): string => n.toLocaleString('en-US');
const yearOf = (today: string): string => today.slice(0, 4);

export function hubTitle(hub: Hub, today: string): string {
  const y = yearOf(today);
  if (hub.kind === 'target') return `${hub.headline} (${y}) — 신청 가능한 지원사업`;
  return `${hubName(hub)} 지원금 총정리 (${y}) — 신청 가능한 지원사업`;
}

export function hubH1(hub: Hub, stats: HubStats, today: string): string {
  const n = fmt(stats.total);
  if (hub.kind === 'province') return `${hub.label} 지원금 ${n}개 — 지금 신청 가능한 지원사업`;
  if (hub.kind === 'city') return `${hub.name} 지원금 ${n}개 — ${hub.name}·${provinceLabel(hub.parent)} 공고 모아보기`;
  return `${hub.headline} — ${yearOf(today)}년 신청 가능한 ${hub.name} 지원사업 ${n}개`;
}

export function hubDescription(hub: Hub, stats: HubStats, today: string): string {
  const n = fmt(stats.total);
  const topA = audienceRows(stats)[0];
  const topB = benefitRows(stats)[0];
  if (hub.kind === 'target') {
    const b = topB ? `${topB.label} 유형 ${fmt(topB.count)}개, ` : '';
    return `${hub.name} 대상 지원금·지원사업 ${n}개를 모았습니다. ${b}마감 임박 ${fmt(stats.closing)}개 등 ${today} 기준 공고를 지역·유형별로 확인하고 공식 공고문에서 자격을 확인하세요.`;
  }
  const a = topA ? `${topA.label} 대상 ${fmt(topA.count)}개, ` : '';
  return `${hubName(hub)} 지역 지원금·지원사업 ${n}개를 모았습니다. ${a}마감 임박 ${fmt(stats.closing)}개 등 ${today} 기준 공고를 확인하고 공식 신청처에서 자격과 접수 기간을 확인하세요.`;
}

/** 본문 문단. `[라벨](/경로)` 형태의 내부 링크를 포함할 수 있다(renderInline 으로 변환). */
export function hubIntro(hub: Hub, stats: HubStats, today: string): string[] {
  const n = fmt(stats.total);
  const aud = audienceRows(stats)
    .slice(0, 3)
    .map((r) => `${r.label} ${fmt(r.count)}개`)
    .join(', ');
  const closing = `마감이 7일 이내인 공고가 ${fmt(stats.closing)}개`;
  if (hub.kind === 'province') {
    const top = audienceRows(stats)[0];
    return [
      hub.fact,
      `이 페이지에는 ${hub.label} 소관 공고와 ${hub.label} 지역이 대상인 공고 ${n}개를 모았고(${today} 기준), 그중 ${closing}${top ? `, ${top.label} 대상이 ${fmt(top.count)}개` : ''}입니다. 전국 단위 공고는 중복을 피하려고 포함하지 않았습니다.`,
    ];
  }
  if (hub.kind === 'city') {
    const parentHub = regionHubByName(hub.parent)!;
    return [
      `${hub.name}는 [${parentHub.label}](${hubPath(parentHub)})에 속한 시입니다. 이 페이지에는 ${hub.name} 지역 공고와 제목·기관명에 ${hub.name}가 들어간 ${parentHub.label}·전국 공고를 합쳐 ${n}개를 모았습니다(${today} 기준).`,
      `${closing}이고${aud ? `, 대상별로는 ${aud} 순으로 많습니다` : ''}. 같은 이름의 다른 지역 공고가 섞이지 않도록 부모 시·도로 걸러냈습니다.`,
    ];
  }
  const types = benefitRows(stats)
    .slice(0, 3)
    .map((r) => `${r.label} ${fmt(r.count)}개`)
    .join(', ');
  return [
    hub.intro,
    `${today} 기준 ${hub.name} 대상 공고는 ${n}개이며${types ? `, 지원 유형은 ${types} 순으로 많습니다` : ''}. 마감이 7일 이내인 공고는 ${fmt(stats.closing)}개입니다.`,
    '자격·소득 기준·신청 기간은 공고마다 다르므로 각 공고의 공식 안내에서 반드시 확인하세요.',
  ];
}

export interface HubFaqItem {
  q: string;
  a: string;
  links?: Array<{ href: string; label: string }>;
}

const REFRESH_ANSWER =
  '매일 오전 6시(KST)에 공공데이터를 동기화해 목록을 갱신합니다. 원문은 기업마당·정부24·K-Startup 등 공식 출처이며, 각 공고 페이지의 원문 링크에서 최신 내용을 확인할 수 있습니다.';

export function hubFaq(hub: Hub, stats: HubStats, today: string): HubFaqItem[] {
  const n = fmt(stats.total);
  const closing = fmt(stats.closing);
  if (hub.kind === 'target') {
    return [
      {
        q: `${hub.name} 지원금은 지금 몇 개나 확인할 수 있나요?`,
        a: `${today} 기준 ${hub.name} 대상으로 분류된 공고는 ${n}개이고, 그중 마감이 7일 이내인 공고는 ${closing}개입니다.${stats.noApply > 0 ? ` 신청 없이 자동 적용되는 혜택도 ${fmt(stats.noApply)}개 포함되어 있습니다.` : ''}`,
      },
      {
        q: `${hub.name} 지원금을 내가 신청할 수 있는지 어떻게 확인하나요?`,
        a: '자격·소득 기준·거주 지역은 공고마다 다릅니다. 공고 상세 페이지의 신청 자격과 제외 대상을 먼저 보고, 최종 여부는 공식 공고문에서 확인하세요. 지역별로 좁히려면 지역별 지원금 모음에서 고를 수 있습니다.',
        links: [{ href: '/regions', label: '지역별 지원금 보기' }],
      },
      { q: `${hub.name} 공고는 얼마나 자주 갱신되나요?`, a: REFRESH_ANSWER },
    ];
  }
  const label = hubName(hub);
  const q1: HubFaqItem = {
    q: `${label}에서 지금 신청 가능한 지원금은 몇 개인가요?`,
    a: `${today} 기준 ${label} 관련 공고 ${n}개가 수집되어 있고, 그중 마감이 7일 이내인 공고는 ${closing}개입니다. 접수 기간은 공고마다 다르므로 신청 전 공식 공고문에서 다시 확인하세요.`,
  };
  if (hub.kind === 'province') {
    return [
      q1,
      {
        q: `${label} 청년 지원금만 모아 보려면?`,
        a: `청년 지원금 총정리에서 청년 대상 공고를 모아 볼 수 있습니다. ${label} 지역 공고 중 청년 대상으로 분류된 것은 ${fmt(stats.audiences.youth)}개입니다.`,
        links: [{ href: '/targets/youth', label: '청년 지원금 총정리 보기' }],
      },
      { q: `${label} 공고는 얼마나 자주 갱신되나요?`, a: REFRESH_ANSWER },
    ];
  }
  return [
    q1,
    {
      q: `${label} 청년·다자녀 혜택만 모아 보려면?`,
      a: `청년 지원금과 다자녀·육아 지원금 페이지에서 대상별로 볼 수 있습니다. ${label} 공고 중 청년 대상은 ${fmt(stats.audiences.youth)}개, 육아·학부모 대상은 ${fmt(stats.audiences.parent)}개입니다.`,
      links: [
        { href: '/targets/youth', label: '청년 지원금 총정리 보기' },
        { href: '/targets/parent', label: '다자녀·출산·육아 지원금 보기' },
      ],
    },
    { q: `${label} 공고는 얼마나 자주 갱신되나요?`, a: REFRESH_ANSWER },
  ];
}

/** 내부 링크 `[라벨](/경로)` 만 허용하는 최소 변환기 (그 외 HTML 은 이스케이프). */
export function renderInline(text: string): string {
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc.replace(/\[([^\]]+)\]\((\/[a-z0-9/-]*)\)/g, '<a href="$2">$1</a>');
}

/** 대상 허브용 관련 가이드 (이미 정렬된 목록에서 카테고리 일치 n편). */
export function pickGuides<T extends { data: { category: string } }>(guides: T[], audience: Audience, n = 3): T[] {
  const cats = TARGET_GUIDE_CATEGORIES[audience];
  return guides.filter((g) => cats.includes(g.data.category)).slice(0, n);
}
