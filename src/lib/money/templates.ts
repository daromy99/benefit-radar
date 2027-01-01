import type { LeakKind } from './types';

export interface LeakTemplate {
  label: string;
  /** 템플릿 버튼에 붙는 한 줄 설명 */
  hint: string;
  dateLabel: string;
  namePlaceholder: string;
  currentLabel: string;
  afterLabel: string;
  /** 폼을 열 때 채워 두는 현재 요금 (무료체험은 0원) */
  defaultCurrentFee: number | null;
  /** D-7 일정에 들어갈 확인 내용 */
  prepare: string;
  /** D-1 일정에 들어갈 결정 내용 */
  decide: string;
}

export const TEMPLATES: Record<LeakKind, LeakTemplate> = {
  mobile: {
    label: '알뜰폰 할인 종료',
    hint: '프로모션 요금이 정상가로 돌아가는 날',
    dateLabel: '할인 종료일',
    namePlaceholder: '예: 알뜰폰 7GB 요금제',
    currentLabel: '현재 월 요금',
    afterLabel: '할인 종료 후 월 요금',
    defaultCurrentFee: null,
    prepare: '종료 후 요금을 확인하고 다른 요금제와 비교하세요.',
    decide: '그대로 쓸지, 요금제를 바꾸거나 번호이동할지 정하세요.',
  },
  internet: {
    label: '인터넷 약정 만료',
    hint: '약정이 끝나 재약정·변경을 고를 수 있는 날',
    dateLabel: '약정 만료일',
    namePlaceholder: '예: 우리집 인터넷+TV',
    currentLabel: '현재 월 요금',
    afterLabel: '약정 만료 후 월 요금',
    defaultCurrentFee: null,
    prepare: '만료 후 요금, 재약정 조건, 결합할인 유지 여부를 확인하세요.',
    decide: '재약정할지, 다른 통신사로 바꿀지 정하세요.',
  },
  ott: {
    label: 'OTT 무료체험 자동결제',
    hint: '무료체험이 끝나고 첫 결제가 되는 날',
    dateLabel: '무료체험 종료일(첫 결제일)',
    namePlaceholder: '예: 영화 구독 무료체험',
    currentLabel: '현재 월 요금 (무료면 0)',
    afterLabel: '자동결제 월 요금',
    defaultCurrentFee: 0,
    prepare: '계속 볼지 생각해 보고 해지 방법과 해지 마감 시각을 확인하세요.',
    decide: '계속 쓰지 않을 거라면 결제 전에 해지하세요.',
  },
  rental: {
    label: '렌탈 계약 만료',
    hint: '정수기·비데 등 계약이 끝나는 날',
    dateLabel: '계약 만료일',
    namePlaceholder: '예: 주방 정수기',
    currentLabel: '현재 월 요금',
    afterLabel: '계약 만료 후 월 요금',
    defaultCurrentFee: null,
    prepare: '소유권 이전, 반납, 재계약 조건과 만료 후 요금을 확인하세요.',
    decide: '계속 쓸지, 반납할지, 새로 계약할지 정하세요.',
  },
};
