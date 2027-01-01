import { describe, expect, it } from 'vitest';
import { DAMAGED_KEY, STORAGE_KEY, addItem, loadStore, parseBackup, removeItem, saveStore, toBackup, updateItem } from '../src/lib/money/store';
import { emptyStore, type StoreData } from '../src/lib/money/types';
import { NOW, hold, memoryKv, money } from './money-helpers';

const draft = { kind: 'ott' as const, name: '영화 구독', endDate: '2027-02-10', currentFee: 0, afterFee: null, memo: '' };
const full: StoreData = { schemaVersion: 1, items: [money(), money({ id: 'b', afterFee: null, memo: '줄1\n줄2' })], holds: [hold()] };

describe('localStorage', () => {
  it('요금을 비운 항목도 저장하고 다시 읽는다', () => {
    const kv = memoryKv();
    const data = addItem(loadStore(kv).data, draft, 'id1', NOW);
    expect(saveStore(kv, data)).toBe(true);
    expect(loadStore(kv)).toEqual({ status: 'ok', data });
    expect(loadStore(kv).data.items[0]!.afterFee).toBeNull();
  });
  it('수정은 만든 날과 다른 항목을 건드리지 않고, 삭제는 그 항목만 지운다', () => {
    const later = '2027-01-05T00:00:00.000Z';
    const edited = updateItem(full, 'b', { ...draft, afterFee: 13_500 }, later);
    expect(edited.items[0]).toEqual(full.items[0]);
    expect(edited.items[1]).toMatchObject({ id: 'b', afterFee: 13_500, createdAt: NOW, updatedAt: later });
    expect(removeItem(full, 'b').items.map((i) => i.id)).toEqual(['abc123']);
    expect(removeItem(full, 'b').holds).toEqual(full.holds);
  });
  it('손상된 값은 지우지 않고 원본을 따로 보관한다', () => {
    const raw = '{"schemaVersion":1,"items":[{"broken"';
    const kv = memoryKv({ [STORAGE_KEY]: raw });
    expect(loadStore(kv)).toEqual({ status: 'damaged', data: emptyStore(), raw });
    saveStore(kv, addItem(emptyStore(), draft, 'id1', NOW));
    expect(kv.map.get(DAMAGED_KEY)).toBe(raw);
  });
  it('저장소를 못 쓰면 예외 대신 상태와 false 로 알린다', () => {
    const blocked = {
      getItem: (): string | null => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(loadStore(blocked).status).toBe('unavailable');
    expect(saveStore(blocked, emptyStore())).toBe(false);
  });
});

describe('JSON 백업 / 복원', () => {
  it('백업한 그대로 복원된다 (2단계용 holds 포함)', () => {
    expect(parseBackup(toBackup(full, NOW))).toEqual({ ok: true, data: full });
    expect(parseBackup(`\uFEFF${toBackup(full, NOW)}`).ok).toBe(true);
  });

  const broken = (change: (v: any) => void): string => {
    const v = JSON.parse(toBackup(full, NOW));
    change(v);
    return JSON.stringify(v);
  };

  it.each<[string, string]>([
    ['빈 파일', ''],
    ['잘린 파일', toBackup(full, NOW).slice(0, -40)],
    ['다른 JSON', '{"items":[]}'],
    ['배열', '[]'],
    ['null', 'null'],
    ['다른 앱', broken((v) => (v.app = 'other'))],
    ['미래 버전', broken((v) => (v.schemaVersion = 2))],
    ['버전 없음', broken((v) => delete v.schemaVersion)],
    ['items 가 배열이 아님', broken((v) => (v.items = {}))],
    ['없는 날짜', broken((v) => (v.items[1].endDate = '2027-02-30'))],
    ['날짜가 숫자', broken((v) => (v.items[0].endDate = 20270320))],
    ['모르는 종류', broken((v) => (v.items[0].kind = 'loan'))],
    ['음수 요금', broken((v) => (v.items[0].afterFee = -1))],
    ['요금이 문자열', broken((v) => (v.items[0].afterFee = '39600'))],
    ['요금 필드 누락', broken((v) => delete v.items[0].afterFee)],
    ['빈 이름', broken((v) => (v.items[0].name = '  '))],
    ['너무 긴 이름', broken((v) => (v.items[0].name = 'x'.repeat(61)))],
    ['id 에 줄바꿈', broken((v) => (v.items[0].id = 'a\r\nATTENDEE:x'))],
    ['중복 id', broken((v) => (v.items[1].id = v.items[0].id))],
    ['손상된 holds', broken((v) => (v.holds[0].price = 'x'))],
    ['너무 큰 파일', `${toBackup(full, NOW)}${' '.repeat(1024 * 1024)}`],
  ])('%s 은(는) 통째로 거부한다', (_label, text) => {
    const r = parseBackup(text);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.length).toBeGreaterThan(0);
  });

  it('모르는 필드는 버린다', () => {
    const r = parseBackup(broken((v) => (v.items[0].cardNumber = '1234')));
    expect(r).toEqual({ ok: true, data: full });
  });
});
