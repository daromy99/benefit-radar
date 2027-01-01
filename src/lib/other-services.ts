// 도도넥스트의 다른 서비스(크로스 프로모션 배너). 문구와 주소는 여기서만 관리한다.
export interface OtherService {
  /** 링크 식별용 짧은 이름 (data-service 속성) */
  id: string;
  name: string;
  /** 이름 옆에 붙는 짧은 보조 표기 (없으면 생략) */
  sub?: string;
  href: string;
  description: string;
  /** 카드 왼쪽 타일 글자 */
  mark: string;
}

export const OTHER_SERVICES_TITLE = '도도넥스트의 다른 서비스';

export const OTHER_SERVICES: OtherService[] = [
  {
    id: 'getaicard',
    name: 'GetAICard',
    sub: '로컬체크',
    href: 'https://getaicard.com',
    description: '가게 정보, 누가 확인했는지까지 — AI 명함 · 로컬체크',
    mark: 'AI',
  },
  {
    id: 'haruread',
    name: '하루리드',
    sub: 'HaruRead',
    href: 'https://haruread.com',
    description: '아이와 부모가 같은 뉴스를 읽고 나누는 데일리 문해력 미션',
    mark: '하',
  },
  {
    id: 'pocketkorea',
    name: '포켓코리아',
    sub: 'PocketKorea',
    href: 'https://pocketkorea.com/foreign-friendly',
    description: '서울 채식 300곳 · 백년가게 39곳 영문·일문 가이드',
    mark: 'P',
  },
  {
    id: 'dodonext-play',
    name: '도도넥스트 /play',
    href: 'https://dodonext.com/play',
    description: 'AI 베댓 리그 등 매일 가볍게 노는 실험실',
    mark: '▶',
  },
];
