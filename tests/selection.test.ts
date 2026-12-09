import { describe, expect, it } from 'vitest';
import { AUDIENCES, BENEFIT_TYPES } from '../src/lib/constants';
import { AUDIENCE_LABELS, BENEFIT_LABELS } from '../src/lib/labels';
import {
  ANY,
  intersectsSelection,
  joinSelection,
  parseSelection,
  selectionLabels,
  selectionValues,
} from '../src/lib/subscribe/selection';

describe('parseSelection', () => {
  it('없음·빈 값·전체는 전체로 정규화', () => {
    for (const v of [undefined, null, '', '  ', ANY]) expect(parseSelection(v, AUDIENCES)).toBe(ANY);
  });

  it('배열·쉼표 문자열을 허용 순서로 정렬하고 중복을 없앤다', () => {
    expect(parseSelection(['parent', 'worker'], AUDIENCES)).toBe('worker,parent');
    expect(parseSelection('parent,worker', AUDIENCES)).toBe('worker,parent');
    expect(parseSelection(['worker', 'worker', ''], AUDIENCES)).toBe('worker');
    expect(parseSelection(['housing', 'cash'], BENEFIT_TYPES)).toBe('cash,housing');
  });

  it('모두 고르면 전체, 허용되지 않은 값이 섞이면 null', () => {
    expect(parseSelection([...AUDIENCES], AUDIENCES)).toBe(ANY);
    expect(parseSelection(AUDIENCES.join(','), AUDIENCES)).toBe(ANY);
    expect(parseSelection('worker,hacker', AUDIENCES)).toBeNull();
    expect(parseSelection(['worker', 3], AUDIENCES)).toBeNull();
    expect(parseSelection({ worker: true }, AUDIENCES)).toBeNull();
    expect(parseSelection(Array.from({ length: 20 }, () => 'worker'), AUDIENCES)).toBeNull();
  });
});

describe('selectionValues / joinSelection / selectionLabels', () => {
  it('저장값을 값 배열로, 값 배열을 저장값으로 되돌린다', () => {
    expect(selectionValues('worker,parent', AUDIENCES)).toEqual(['worker', 'parent']);
    expect(selectionValues(ANY, AUDIENCES)).toEqual([]);
    expect(selectionValues('nope,worker', AUDIENCES)).toEqual(['worker']);
    expect(joinSelection(['parent', 'worker'], AUDIENCES)).toBe('worker,parent');
    expect(joinSelection([], AUDIENCES)).toBe(ANY);
    expect(joinSelection([...AUDIENCES], AUDIENCES)).toBe(ANY);
  });

  it('한국어 라벨을 · 로 이어 보여 준다', () => {
    expect(selectionLabels('worker,parent', AUDIENCES, AUDIENCE_LABELS)).toBe('직장인 · 육아·학부모');
    expect(selectionLabels('cash,housing', BENEFIT_TYPES, BENEFIT_LABELS)).toBe('현금·환급 · 주거');
    expect(selectionLabels(ANY, BENEFIT_TYPES, BENEFIT_LABELS)).toBe(ANY);
  });
});

describe('intersectsSelection', () => {
  it('전체는 항상 통과, 하나라도 겹치면 통과, 없으면 불일치', () => {
    expect(intersectsSelection(ANY, ['worker'], AUDIENCES)).toBe(true);
    expect(intersectsSelection(undefined, [], BENEFIT_TYPES)).toBe(true);
    expect(intersectsSelection('worker,parent', ['parent'], AUDIENCES)).toBe(true);
    expect(intersectsSelection('worker,parent', ['youth'], AUDIENCES)).toBe(false);
    expect(intersectsSelection('cash', [], BENEFIT_TYPES)).toBe(false);
  });
});
