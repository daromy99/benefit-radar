import { describe, expect, it } from 'vitest';
import { unwrapRows, type KStartupRow } from '../scripts/sources/kstartup';
import { describeErrorBody } from '../scripts/sources/types';

const row = (sn: string): KStartupRow => ({ pbanc_sn: sn, biz_pbanc_nm: `공고 ${sn}` });

describe('K-Startup 어댑터 응답 형태', () => {
  it('v2 명세(data.item 배열)를 읽는다 — 2026-11-25 개편 후 실제 형태', () => {
    const page = { currentCount: 2, data: { item: [row('1'), row('2')] }, totalCount: 2 };
    expect(unwrapRows(page).map((r) => r.pbanc_sn)).toEqual(['1', '2']);
  });
  it('v1 형태(data 배열)도 계속 읽는다', () => {
    expect(unwrapRows({ data: [row('3')] }).map((r) => r.pbanc_sn)).toEqual(['3']);
  });
  it('결과가 비었거나 형태가 다르면 빈 배열 (수집 중단 없이 다음 페이지 판정)', () => {
    expect(unwrapRows({})).toEqual([]);
    expect(unwrapRows({ data: { item: undefined } })).toEqual([]);
  });
});

describe('공공데이터포털 오류 본문 요약', () => {
  it('cmmMsgHeader 의 errMsg·코드를 뽑는다', () => {
    const body = JSON.stringify({
      OpenAPI_ServiceResponse: {
        cmmMsgHeader: {
          errMsg: 'SERVICE_KEY_IS_NOT_REGISTERED_ERROR',
          returnAuthMsg: '등록되지 않은 서비스키',
          returnReasonCode: '30',
        },
      },
    });
    expect(describeErrorBody(body)).toBe('SERVICE_KEY_IS_NOT_REGISTERED_ERROR code 30');
  });
  it('본문에 키가 섞여 있어도 지우고, JSON 이 아니면 앞부분만 남긴다', () => {
    expect(describeErrorBody('<html>denied serviceKey=abc%2Bdef&x=1</html>')).toBe(
      '<html>denied serviceKey=***&x=1</html>',
    );
  });
});
