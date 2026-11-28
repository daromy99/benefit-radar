import { describe, expect, it } from 'vitest';
import { bizinfoRegions } from '../scripts/sources/bizinfo';
import { gov24Adapter } from '../scripts/sources/gov24';

const ctx = { today: '2026-11-29', env: {} };

function gov24(agency: string, type: string) {
  return gov24Adapter.toDraft(
    { 서비스ID: 'X1', 서비스명: '학생교육비 지원', 소관기관명: agency, 소관기관유형: type, 신청기한: '상시' } as never,
    ctx,
  )!;
}

describe('보조금24 지역 판정', () => {
  it('시·도 교육청은 소관기관유형과 무관하게 해당 지역 (실데이터 회귀: 꿈드리미 → 전국으로 노출되던 건)', () => {
    expect(gov24('전남광주통합특별시교육청', '교육청').regions).toEqual(['전남', '광주']);
    expect(gov24('서울특별시교육청', '공공기관').regions).toEqual(['서울']);
    expect(gov24('경기도교육청', '').regions).toEqual(['경기']);
  });
  it('중앙부처·전국 공공기관은 전국 유지', () => {
    expect(gov24('보건복지부', '중앙행정기관').regions).toEqual(['전국']);
    expect(gov24('서울올림픽기념국민체육진흥공단', '공공기관').regions).toEqual(['전국']);
  });
});

describe('기업마당 지역 판정', () => {
  it('지자체 소관이면 해시태그보다 기관 지역 우선', () => {
    expect(bizinfoRegions({ jrsdInsttNm: '전남광주통합특별시', hashtags: '서울,관광' })).toEqual(['전남', '광주']);
    expect(bizinfoRegions({ jrsdInsttNm: '부산광역시', hashtags: '' })).toEqual(['부산']);
  });
  it('중앙부처 소관이면 해시태그 지역, 없으면 전국', () => {
    expect(bizinfoRegions({ jrsdInsttNm: '중소벤처기업부', hashtags: '경기,제조' })).toEqual(['경기']);
    expect(bizinfoRegions({ jrsdInsttNm: '중소벤처기업부', hashtags: '창업' })).toEqual(['전국']);
  });
});
