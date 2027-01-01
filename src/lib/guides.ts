// 계약 진단 가이드 목록. 허브·메인 하단·관련 글·구조화 데이터·테스트가 모두 이 배열을 쓴다.
// 본문은 src/pages/guides/<slug>.astro 에 있다.

export interface GuideSource {
  label: string;
  /** 회사마다 주소가 다른 곳(가입한 회사 앱 등)은 비운다 */
  href?: string;
  /** 그 페이지에서 무엇을 확인해야 하는지 */
  check: string;
}

export interface GuideTool {
  /** 메인 화면의 도구 위치 */
  href: '/#compare' | '/#sms' | '/#register';
  label: string;
  /** 이 글의 내용을 도구에 어떻게 넣는지 */
  how: string;
}

export interface Guide {
  slug: string;
  /** h1 이자 <title> */
  title: string;
  description: string;
  /** 목록에서 보여 줄 질문형 한 줄 */
  question: string;
  published: string;
  /** 본문과 출처를 마지막으로 확인한 날. 내용을 다시 확인했을 때만 바꾼다 */
  last_verified: string;
  tools: readonly GuideTool[];
  sources: readonly GuideSource[];
}

const DATE = '2027-01-02';

const DISPUTE: GuideSource = {
  label: '통신분쟁조정위원회 (상담 142-246)',
  href: 'https://www.tdrc.kr',
  check: '통신사와 위약금·해지 문제가 풀리지 않을 때 분쟁조정을 신청하는 곳',
};
const ONE_STOP: GuideSource = {
  label: '정책브리핑: 유료방송·초고속인터넷 원스톱전환서비스',
  href: 'https://www.korea.kr/news/policyNewsView.do?newsId=148875151',
  check: '새 회사에 가입을 신청하면서 기존 회사 해지까지 함께 처리하는 절차와 대상 사업자',
};
const KT_TERMS: GuideSource = {
  label: 'KT 인터넷 이용약관 (2025년 5월판)',
  href: 'https://corp.kt.com/attach/board/BS00000005/70/(%EC%9D%B4%EC%9A%A9%EC%95%BD%EA%B4%80+%EC%A0%84%EB%AC%B8)+%EC%9D%B8%ED%84%B0%EB%84%B7%EC%84%9C%EB%B9%84%EC%8A%A4+%EC%9D%B4%EC%9A%A9%EC%95%BD%EA%B4%80_202505.pdf',
  check: '할인반환금 계산표와 약정 만료 뒤 자동 연장 조항. 다른 통신사는 해당 회사 약관에서 같은 항목 확인',
};

export const GUIDES: readonly Guide[] = [
  {
    slug: 'mvno-discount-end',
    title: '알뜰폰 할인 종료일 확인과 12개월 부담 계산법',
    description:
      '알뜰폰 할인 마지막 날과 정상 요금 적용 시작일을 구분하고, 청구서에서 확인할 줄과 12개월 추가 부담 계산, 번호이동 3개월 제한까지 점검합니다.',
    question: '할인은 언제 끝나고, 그대로 두면 1년에 얼마가 더 나갈까?',
    published: DATE,
    last_verified: DATE,
    tools: [
      { href: '/#sms', label: '할인 안내 문자 진단하기', how: '받은 안내 문자를 붙여넣으면 날짜와 금액 후보를 찾아 12개월 부담까지 계산합니다.' },
      { href: '/#register', label: '정상 요금 시작일 등록하기', how: '문자가 없다면 ‘알뜰폰 할인 종료’를 골라 날짜와 두 요금을 직접 넣으세요.' },
    ],
    sources: [
      { label: '한국통신사업자연합회: 이동전화 번호이동', href: 'https://www.ktoa.or.kr/ko/business/mnp/contents', check: '번호이동이 제한되는 3개월의 기준일과 예외 신청 방법' },
      { label: '알뜰폰 허브', href: 'https://www.mvnohub.kr', check: '여러 알뜰폰 회사의 현재 요금제와 할인 조건' },
      { label: '가입한 알뜰폰 회사의 앱·홈페이지', check: '내 회선의 할인 종료일과 정상 요금. 이 두 값은 가입한 회사만 확정해 줄 수 있습니다' },
    ],
  },
  {
    slug: 'internet-cancel-vs-keep',
    title: '인터넷 약정 해지 vs 만료까지 유지, 손익 비교 가이드',
    description:
      '할인반환금·사은품 반환금·설치비까지 넣어 인터넷을 지금 해지할지 만료까지 둘지 비교합니다. 결과가 반대로 나오는 계산 예제 2개와 손익분기 공식을 담았습니다.',
    question: '위약금을 내고라도 지금 옮기는 게 나을까?',
    published: DATE,
    last_verified: DATE,
    tools: [
      { href: '/#compare', label: '내 숫자로 해지 vs 유지 계산하기', how: '할인반환금·사은품 반환금·설치비는 더해서 ‘지금 해지 위약금’ 칸에, 줄어드는 결합 할인은 ‘변경 후 월 요금’에 더해 넣으세요.' },
    ],
    sources: [
      { label: '정책브리핑: 초고속인터넷 약정 해지 위약금 인하', href: 'https://www.korea.kr/news/policyNewsView.do?newsId=148918180', check: '약정 후반부 위약금이 줄어드는 구조와 통신사별 시행일' },
      KT_TERMS,
      ONE_STOP,
      { label: '정책브리핑: 통신서비스 해지 시 유의사항 5가지', href: 'https://m.korea.kr/multi/visualNewsView.do?newsId=148922435', check: '위약금이 면제되는 경우와 해지할 때 챙길 것' },
      DISPUTE,
    ],
  },
  {
    slug: 'ott-free-trial-billing-date',
    title: 'OTT 무료체험 자동결제 막는 법: 첫 결제일과 체험 종료일 구분',
    description:
      'OTT 무료체험의 체험 종료일·해지 마감·첫 결제일을 구분하고, 웹·iPhone·Android 가입 경로별로 구독 해지를 확인하는 체크리스트를 제공합니다.',
    question: '체험이 끝나기 전, 정확히 언제까지 어디서 해지해야 할까?',
    published: DATE,
    last_verified: DATE,
    tools: [
      { href: '/#register', label: '첫 결제일 등록하고 캘린더에 넣기', how: '‘OTT 무료체험 자동결제’를 고르고 현재 요금 0원, 첫 결제 예정일을 넣으면 D-7·D-1 일정을 만들 수 있습니다.' },
      { href: '/#sms', label: '결제 예정 문자 진단하기', how: '결제 예정 안내를 문자로 받았다면 붙여넣어 날짜와 금액 후보를 찾으세요.' },
    ],
    sources: [
      { label: 'Apple 지원: 구독을 취소하려는 경우', href: 'https://support.apple.com/ko-kr/118428', check: 'iPhone 메뉴 경로와 무료 체험은 종료 24시간 전까지 취소하라는 안내' },
      { label: 'Google Play 고객센터: 정기 결제 취소', href: 'https://support.google.com/googleplay/answer/7018481?hl=ko&co=GENIE.Platform%3DAndroid', check: 'Android 메뉴 경로와 앱을 지워도 결제가 계속된다는 안내' },
      { label: 'Apple 환불 요청', href: 'https://reportaproblem.apple.com', check: 'App Store로 이미 결제된 구독의 환불 신청' },
      { label: '정책브리핑: 유료 전환 전 30일 이내 소비자 동의', href: 'https://www.korea.kr/news/policyNewsView.do?newsId=148939436', check: '무료에서 유료로 바꿀 때 사업자가 지켜야 하는 동의·고지 의무' },
      { label: '소비자24 · 1372 소비자상담센터 (국번 없이 1372)', href: 'https://www.consumer.go.kr', check: '동의 없이 결제됐거나 해지를 받아 주지 않을 때 상담' },
    ],
  },
  {
    slug: 'internet-renewal-compare',
    title: '인터넷 재약정 vs 신규가입 비교 체크리스트',
    description:
      '인터넷 약정 만료 30일 전에 확인할 6가지와 고객센터에 물어볼 문장, 결합할인·장비 임대료를 넣으면 순위가 바뀌는 36개월 총액 계산 예제를 정리했습니다.',
    question: '만료 30일 전, 재약정과 신규가입 중 무엇이 쌀까?',
    published: DATE,
    last_verified: DATE,
    tools: [
      { href: '/#register', label: '약정 만료일 등록하고 D-7 일정 만들기', how: '‘인터넷 약정 만료’를 고르고 만료일을 넣으세요. 30일 전 확인은 캘린더에 따로 적어 두는 편이 좋습니다.' },
      { href: '/#compare', label: '아직 약정이 남았다면 비교하기', how: '만료 전에 옮길 생각이라면 남은 개월 수와 위약금을 넣어 기다리는 비용과 비교하세요.' },
    ],
    sources: [
      KT_TERMS,
      ONE_STOP,
      { label: 'SK브로드밴드: 결합 할인 안내', href: 'https://www.bworld.co.kr/event/page.do?menu_id=B01010000', check: '결합 상품별 할인 대상과 할인이 중단되는 조건' },
      { label: '스마트초이스', href: 'https://www.smartchoice.or.kr', check: '통신사별 요금과 결합상품 정보' },
    ],
  },
  {
    slug: 'bundle-discount-loss',
    title: '통신사 결합 할인 해지 시 가구 전체 요금 점검법',
    description:
      '인터넷이나 휴대폰 한 회선을 옮길 때 가족 결합 할인이 얼마나 줄어드는지 모바일·인터넷·TV로 나눠 계산합니다. 손해와 이득이 갈리는 예제 2개를 담았습니다.',
    question: '인터넷만 바꿨는데 왜 가족 휴대폰 요금이 올랐을까?',
    published: DATE,
    last_verified: DATE,
    tools: [
      { href: '/#compare', label: '결합 손실까지 넣어 비교하기', how: '‘현재 월 요금’과 ‘변경 후 월 요금’에 인터넷 요금 대신 가구 전체 합계를 넣으면 결합 할인 변동까지 비교됩니다.' },
    ],
    sources: [
      { label: 'T world: 요즘가족결합', href: 'https://m.tworld.co.kr/product/callplan?prod_id=NH00000157', check: '인터넷을 해지했을 때 결합이 유지되는지와 회선 수별 할인 금액' },
      { label: 'KT 결합서비스 이용약관 (2026년 2월판)', href: 'https://corp.kt.com/attach/board/BS00000004/10541/%EA%B2%B0%ED%95%A9%EC%84%9C%EB%B9%84%EC%8A%A4+%EC%9D%B4%EC%9A%A9%EC%95%BD%EA%B4%80_20260227.pdf', check: '내 결합 상품의 할인 조건, 구성원 변경과 해지 조항' },
      { label: 'LG유플러스: 결합 상품 자주 묻는 질문', href: 'https://www.lguplus.com/plan/addon/faq/Link100476', check: '가족 대표자가 빠질 때의 처리와 남은 회선의 할인' },
      { label: 'SK브로드밴드: 결합 할인 안내', href: 'https://www.bworld.co.kr/event/page.do?menu_id=B01010000', check: '결합 할인이 자동으로 중단되는 경우' },
    ],
  },
  {
    slug: 'rental-contract-end-checklist',
    title: '정수기·비데·안마의자 렌탈 만료 체크리스트',
    description:
      '렌탈 의무사용기간·소유권 이전일·계약 종료일을 구분하고, 정수기·비데·안마의자별 반환 조건과 재약정 전 확인 사항, 중도 해지 위약금 계산 예제를 제공합니다.',
    question: '렌탈이 끝나면 내 것이 될까, 돌려줘야 할까?',
    published: DATE,
    last_verified: DATE,
    tools: [
      { href: '/#register', label: '렌탈 계약 만료일 등록하기', how: '‘렌탈 계약 만료’를 고르고 계약 종료일을 넣으세요. 의무사용기간과 소유권 이전일은 메모에 적어 두면 됩니다.' },
      { href: '/#sms', label: '렌탈 만료 안내 문자 진단하기', how: '만료 안내 문자에 날짜가 여러 개라면 붙여넣어 어떤 날짜가 있는지 먼저 살펴보세요.' },
    ],
    sources: [
      { label: '국가법령정보센터: 소비자분쟁해결기준', href: 'https://www.law.go.kr/행정규칙/소비자분쟁해결기준', check: '별표의 물품대여(렌탈) 항목에서 중도 해지 위약금과 철거비 기준' },
      { label: '소비자24: 정수기 렌탈계약 해지 위약금 상담 사례', href: 'https://www.consumer.go.kr/user/ftc/consumer/cnsltcase/114/selectCnsltCaseView.do?prgnCnsltCaseSn=52539', check: '의무사용기간이 1년을 넘는 계약에 10% 기준을 적용한 설명' },
      { label: '정책브리핑: 소비자분쟁해결기준 개정안', href: 'https://www.korea.kr/briefing/pressReleaseView.do?newsId=156789325', check: '부품 단종으로 소유권을 넘길 수 없을 때의 기준 등 바뀌는 내용' },
      { label: '소비자24 · 1372 소비자상담센터 (국번 없이 1372)', href: 'https://www.consumer.go.kr', check: '위약금이나 만료 뒤 인출 문제로 회사와 합의가 안 될 때 상담' },
    ],
  },
];

export const GUIDES_TITLE = '계약 진단 가이드';
export const GUIDES_DESCRIPTION =
  '알뜰폰 할인 종료, 인터넷 해지와 재약정, OTT 무료체험, 가족 결합 할인, 렌탈 만료까지. 계약이 끝나기 전에 확인할 체크리스트와 계산 예제를 모았습니다.';

export function guidePath(slug: string): string {
  return `/guides/${slug}`;
}

export function findGuide(slug: string): Guide {
  const guide = GUIDES.find((g) => g.slug === slug);
  if (!guide) throw new Error(`알 수 없는 가이드: ${slug}`);
  return guide;
}
