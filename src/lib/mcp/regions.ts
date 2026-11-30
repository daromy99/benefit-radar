import type { Region } from '../constants';

/** 시·도 → 인덱스 파일명용 영문 코드 (idx/r/{code}.txt). */
export const REGION_CODES: Record<Region, string> = {
  전국: 'nationwide',
  서울: 'seoul',
  부산: 'busan',
  대구: 'daegu',
  인천: 'incheon',
  광주: 'gwangju',
  대전: 'daejeon',
  울산: 'ulsan',
  세종: 'sejong',
  경기: 'gyeonggi',
  강원: 'gangwon',
  충북: 'chungbuk',
  충남: 'chungnam',
  전북: 'jeonbuk',
  전남: 'jeonnam',
  경북: 'gyeongbuk',
  경남: 'gyeongnam',
  제주: 'jeju',
};

export const CODE_TO_REGION: Record<string, Region> = Object.fromEntries(
  Object.entries(REGION_CODES).map(([r, c]) => [c, r as Region]),
) as Record<string, Region>;
