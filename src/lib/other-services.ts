// 도도넥스트의 다른 서비스(크로스 프로모션 배너). 문구·주소·브랜드 자산은 여기서만 관리한다.
// 로고 파일은 각 서비스의 실제 사이트에서 가져온 브랜드 아이콘을 그대로 복사한 것(public/images/services/).
// 브랜드 색은 각 아이콘·favicon 에서 뽑은 원색이다 — 카드마다 서비스가 한눈에 달라 보이게 한다.
export interface OtherServiceBrand {
  /** 아이콘·상단 띠·테두리에 쓰는 서비스 고유 원색 (실제 사이트 favicon·로고 색) */
  accent: string;
  /** 서비스 이름·보조 표기·바로 가기 글자에 쓰는 짙은 브랜드 색 (흰 배경 대비 4.5:1 이상) */
  ink: string;
  /** 카드 배경에 옅게 깔는 브랜드 틴트 */
  soft: string;
}

export interface OtherService {
  /** 링크 식별용 짧은 이름 (data-service 속성) */
  id: string;
  name: string;
  /** 이름 옆에 붙는 짧은 보조 표기 (없으면 생략) */
  sub?: string;
  href: string;
  description: string;
  /** 실제 서비스 로고 이미지 (public 기준 경로) */
  logo: string;
  brand: OtherServiceBrand;
}

export const OTHER_SERVICES_TITLE = '도도넥스트의 다른 서비스';

export const OTHER_SERVICES: OtherService[] = [
  {
    id: 'getaicard',
    name: 'GetAICard',
    sub: '로컬체크',
    href: 'https://getaicard.com',
    description: '가게 정보, 누가 확인했는지까지 — AI 명함 · 로컬체크',
    // getaicard.com/favicon.svg — 남색 타일(#0b1b34) + 흰 명함 + 초록 반짝임(#10b981)
    logo: '/images/services/getaicard.svg',
    brand: { accent: '#10b981', ink: '#0b1b34', soft: '#ecfdf5' },
  },
  {
    id: 'haruread',
    name: '하루리드',
    sub: 'HaruRead',
    href: 'https://haruread.com',
    description: '아이와 부모가 같은 뉴스를 읽고 나누는 데일리 문해력 미션',
    // haruread 레포의 공식 앱 아이콘(src/assets/brand-icon.png) — 초코색 타일(#2d2118) + 크림 알(#fff3d1) + 주황 웃음(#e8731a)
    logo: '/images/services/haruread.png',
    brand: { accent: '#e8731a', ink: '#2d2118', soft: '#fff7e6' },
  },
  {
    id: 'pocketkorea',
    name: '포켓코리아',
    sub: 'PocketKorea',
    href: 'https://pocketkorea.com/foreign-friendly',
    description: '서울 채식 300곳 · 백년가게 39곳 영문·일문 가이드',
    // pocketkorea.com/favicon.svg — 주황 타일(#ff5a1f) + 흰 주머니 + 태극
    logo: '/images/services/pocketkorea.svg',
    brand: { accent: '#ff5a1f', ink: '#b4340f', soft: '#fff1e8' },
  },
  {
    id: 'dodonext-play',
    name: '도도넥스트 /play',
    href: 'https://dodonext.com/play',
    description: 'AI 베댓 리그 등 매일 가볍게 노는 실험실',
    // dodonext.com/favicon.svg (그리고 /play 헤더 로고) — 남색 타일(#0a1730) + 노란 별(#ffc93c)
    logo: '/images/services/dodonext-play.svg',
    brand: { accent: '#ffc93c', ink: '#0a1730', soft: '#fff9e0' },
  },
];
