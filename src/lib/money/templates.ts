import type { LeakKind } from './types';

export interface LeakTemplate {
  label: string;
  /** 템플릿 버튼에 붙는 한 줄 설명 */
  hint: string;
  dateLabel: string;
  /** 날짜 입력칸 아래 도움말. 헷갈리기 쉬운 다른 날짜와 구분해 준다 */
  dateHelp: string;
  /** ‘내 만료일 어디서 확인하나요?’ 에 펼쳐지는 확인 경로 */
  whereToCheck: readonly string[];
  namePlaceholder: string;
  currentLabel: string;
  afterLabel: string;
  /** 폼을 열 때 채워 두는 현재 요금 (무료체험은 0원) */
  defaultCurrentFee: number | null;
  /** D-7 일정에 들어갈 확인 내용 */
  prepare: string;
  /** D-1 일정에 들어갈 결정 내용 */
  decide: string;
  /** 당일 일정에 들어갈 확인 내용 */
  onDay: string;
}

export const TEMPLATES: Record<LeakKind, LeakTemplate> = {
  mobile: {
    label: '알뜰폰 할인 종료',
    hint: '프로모션 요금이 정상가로 돌아가는 날',
    dateLabel: '정상 요금 적용 시작일',
    dateHelp: '할인이 끝나고 정상 요금이 처음 적용되는 날입니다. 할인 마지막 날만 안다면 그다음 날을 적으세요.',
    whereToCheck: [
      '가입한 알뜰폰 회사 앱·홈페이지의 ‘마이페이지 → 요금제/부가서비스’에서 할인 기간을 확인하세요.',
      '가입할 때 받은 문자나 가입신청서에서 ‘프로모션’, ‘할인 기간’을 찾아보세요.',
      '나오지 않으면 고객센터에 ‘할인이 끝나고 정상 요금이 적용되는 날’을 물어보세요.',
    ],
    namePlaceholder: '예: 알뜰폰 7GB 요금제',
    currentLabel: '현재 월 요금',
    afterLabel: '할인 종료 후 월 요금',
    defaultCurrentFee: null,
    prepare: '종료 후 요금을 확인하고 다른 요금제와 비교하세요.',
    decide: '그대로 쓸지, 요금제를 바꾸거나 번호이동할지 정하세요.',
    onDay: '오늘부터 정상 요금이 적용됩니다. 바뀐 요금을 확인하세요.',
  },
  internet: {
    label: '인터넷 약정 만료',
    hint: '약정이 끝나 재약정·변경을 고를 수 있는 날',
    dateLabel: '약정 만료일',
    dateHelp: '약정 기간의 마지막 날입니다. 인터넷·TV·결합 상품의 만료일이 서로 다를 수 있으니 각각 확인하세요.',
    whereToCheck: [
      '통신사 앱·홈페이지의 ‘마이페이지 → 가입 정보 → 약정 정보’에서 만료일과 예상 위약금을 확인하세요.',
      '인터넷과 TV의 약정 시작일이 다르면 만료일도 다릅니다. 상품별로 보세요.',
      '나오지 않으면 고객센터에 ‘약정 만료일과 오늘 기준 위약금’을 물어보세요.',
    ],
    namePlaceholder: '예: 우리집 인터넷+TV',
    currentLabel: '현재 월 요금',
    afterLabel: '약정 만료 후 월 요금',
    defaultCurrentFee: null,
    prepare: '만료 후 요금, 재약정 조건, 결합할인 유지 여부를 확인하세요.',
    decide: '재약정할지, 다른 통신사로 바꿀지 정하세요.',
    onDay: '오늘 약정이 만료됩니다. 만료 후 요금과 할인 변경을 확인하세요.',
  },
  ott: {
    label: 'OTT 무료체험 자동결제',
    hint: '무료체험이 끝나고 첫 결제가 되는 날',
    dateLabel: '첫 결제 예정일',
    dateHelp: '요금이 처음 빠져나가는 날입니다. 무료체험 종료일과 다를 수 있으니 결제 예정일을 확인해 적으세요.',
    whereToCheck: [
      '서비스의 ‘계정 → 멤버십/구독 관리’에서 다음 결제일을 확인하세요.',
      '앱에서 가입했다면 App Store ‘구독’ 또는 Google Play ‘정기 결제’에서 확인하세요.',
      '해지 마감은 결제일보다 하루 이상 빠를 수 있습니다. 해지 조건도 함께 보세요.',
    ],
    namePlaceholder: '예: 영화 구독 무료체험',
    currentLabel: '현재 월 요금 (무료면 0)',
    afterLabel: '자동결제 월 요금',
    defaultCurrentFee: 0,
    prepare: '계속 볼지 생각해 보고 해지 방법과 해지 마감 시각을 확인하세요.',
    decide: '계속 쓰지 않을 거라면 결제 전에 해지하세요.',
    onDay: '오늘 첫 결제가 예정되어 있습니다. 결제 여부를 확인하세요.',
  },
  rental: {
    label: '렌탈 계약 만료',
    hint: '정수기·비데 등 계약이 끝나는 날',
    dateLabel: '계약 만료일',
    dateHelp: '렌탈 계약이 끝나는 날입니다. 의무사용기간이 끝나는 날이나 소유권 이전일과 다를 수 있습니다.',
    whereToCheck: [
      '렌탈 회사 앱·홈페이지의 ‘마이페이지 → 계약 정보’나 계약서에서 계약 기간을 확인하세요.',
      '의무사용기간, 계약 만료일, 소유권 이전일을 따로 확인하세요.',
      '나오지 않으면 고객센터에 ‘계약 만료일과 만료 후 요금’을 물어보세요.',
    ],
    namePlaceholder: '예: 주방 정수기',
    currentLabel: '현재 월 요금',
    afterLabel: '계약 만료 후 월 요금',
    defaultCurrentFee: null,
    prepare: '소유권 이전, 반납, 재계약 조건과 만료 후 요금을 확인하세요.',
    decide: '계속 쓸지, 반납할지, 새로 계약할지 정하세요.',
    onDay: '오늘 계약이 만료됩니다. 만료 후 요금과 소유권·반납 절차를 확인하세요.',
  },
};
