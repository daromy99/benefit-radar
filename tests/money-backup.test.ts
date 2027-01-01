import { describe, expect, it, vi } from 'vitest';
import { backupState, dataVersion, decodeBackup, encodeBackup, hash, loadBackupMeta, saveBackupMeta } from '../src/lib/money/backup';
import { dday, dueSoon } from '../src/lib/money/dashboard';
import { isInAppBrowser } from '../src/lib/money/inapp';
import { STORAGE_KEY, addItem, loadStore, parseBackup, saveStore, setItemStatus, toBackup, updateItem } from '../src/lib/money/store';
import { emptyStore, type StoreData } from '../src/lib/money/types';
import { NOW, hold, memoryKv, money } from './money-helpers';

const full: StoreData = {
  schemaVersion: 1,
  items: [money({ name: '한글 😀 <b>' }), money({ id: 'b', status: 'changed', afterFee: null, memo: '줄1\n줄2' })],
  holds: [hold()],
};
const draft = { kind: 'ott' as const, name: '영화 구독', endDate: '2027-02-10', currentFee: 0, afterFee: null, memo: '' };

describe('압축 백업 코드', () => {
  it('그대로 복원된다 (한글·이모지·줄바꿈·상태·holds 포함)', async () => {
    const code = await encodeBackup(full, NOW);
    expect(code).toMatch(/^MLC1\.d\.[0-9a-z]+\.[A-Za-z0-9_-]+$/);
    expect(await decodeBackup(code)).toEqual({ ok: true, data: full });
  });
  it('500개 항목은 JSON 보다 훨씬 짧고, 그대로 복원된다', async () => {
    const data = { ...full, items: Array.from({ length: 500 }, (_, i) => money({ id: `id${i}`, memo: `메모 ${i}` })) };
    const code = await encodeBackup(data, NOW);
    expect(code.length).toBeLessThan(toBackup(data, NOW, 0).length / 4);
    expect(await decodeBackup(code)).toEqual({ ok: true, data });
  });
  it('메신저가 넣은 줄바꿈과 공백은 괜찮다', async () => {
    const code = await encodeBackup(full, NOW);
    expect((await decodeBackup(` ${code.replace(/(.{40})/g, '$1\n')}\u200b `)).ok).toBe(true);
  });
  it('압축 기능이 없는 브라우저에서도 코드를 만들고 읽는다', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    try {
      const code = await encodeBackup(full, NOW);
      expect(code.startsWith('MLC1.j.')).toBe(true);
      expect(await decodeBackup(code)).toEqual({ ok: true, data: full });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('잘리거나 바뀐 코드는 거부하고 기존 데이터를 그대로 둔다', async () => {
    const code = await encodeBackup(full, NOW);
    const kv = memoryKv();
    saveStore(kv, full);
    const before = kv.map.get(STORAGE_KEY);
    const bad = ['', '   ', 'hello', code.slice(0, -5), code.slice(5), code.replace('MLC1', 'MLC2'), code.replace('.d.', '.j.'), `${code}AAAA`, `${code}!`];
    for (const text of bad) expect((await decodeBackup(text)).ok, text.slice(0, 20)).toBe(false);
    expect(kv.map.get(STORAGE_KEY)).toBe(before);
  });
  it('본문을 한 글자라도 바꾸면 거부한다', async () => {
    const code = await encodeBackup(full, NOW);
    const start = code.lastIndexOf('.') + 1;
    for (let i = start; i < code.length; i += 1) {
      const changed = code.slice(0, i) + (code[i] === 'A' ? 'B' : 'A') + code.slice(i + 1);
      expect((await decodeBackup(changed)).ok, `글자 ${i - start}`).toBe(false);
    }
  });
  const forge = (mode: 'd' | 'j', bytes: Buffer) => `MLC1.${mode}.${hash(bytes.toString('base64url'))}.${bytes.toString('base64url')}`;
  const plain = (json: string) => forge('j', Buffer.from(json));
  it('해시까지 맞춘 변조 코드도 항목 검증에서 거부한다', async () => {
    const json = toBackup(full, NOW, 0);
    expect((await decodeBackup(plain(json))).ok).toBe(true);
    expect((await decodeBackup(plain(json.replace('"mobile"', '"loan"')))).ok).toBe(false);
    expect((await decodeBackup(plain(json.replace('"changed"', '"hacked"')))).ok).toBe(false);
    expect((await decodeBackup(plain(json.replace('money-leak-calendar', 'other')))).ok).toBe(false);
  });
  it('지나치게 크게 풀리는 코드는 거부한다', async () => {
    const zipped = new Blob([new Uint8Array(20 * 1024 * 1024)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    expect((await decodeBackup(forge('d', Buffer.from(await new Response(zipped).arrayBuffer())))).ok).toBe(false);
  });
});

describe('백업 상태', () => {
  it('미백업 → 백업됨 → 수정 후 백업 필요', () => {
    const kv = memoryKv();
    expect(backupState(emptyStore(), null)).toBe('empty');
    expect(backupState(full, loadBackupMeta(kv))).toBe('none');
    saveBackupMeta(kv, { version: dataVersion(full), at: NOW });
    expect(backupState(full, loadBackupMeta(kv))).toBe('fresh');
    expect(backupState(setItemStatus(full, 'b', 'cancelled', NOW), loadBackupMeta(kv))).toBe('stale');
  });
  it('다시 읽어 속성 순서가 달라져도 같은 버전이다', () => {
    const kv = memoryKv();
    const data = addItem(emptyStore(), draft, 'id1', NOW);
    saveStore(kv, data);
    expect(Object.keys(loadStore(kv).data.items[0]!)).not.toEqual(Object.keys(data.items[0]!));
    expect(dataVersion(loadStore(kv).data)).toBe(dataVersion(data));
  });
  it('기록이 깨졌으면 미백업으로 본다', () => {
    for (const raw of ['{', 'null', '[]', '{"version":1,"at":"x"}', '{"version":"a","at":"x"}']) {
      expect(loadBackupMeta(memoryKv({ 'money-leak-calendar:backup': raw }))).toBeNull();
    }
  });
});

describe('항목 상태', () => {
  /** v2 이전 버전이 저장하던 모양: status 가 없다. */
  const legacy = JSON.stringify({ ...full, items: full.items.map(({ status: _s, ...it }) => it) });

  it('상태가 없던 저장 데이터와 백업 파일은 ‘확인 전’ 으로 읽고 나머지는 그대로 둔다', () => {
    const expected = { ...full, items: full.items.map((it) => ({ ...it, status: 'pending' })) };
    expect(loadStore(memoryKv({ [STORAGE_KEY]: legacy }))).toEqual({ status: 'ok', data: expected });
    expect(parseBackup(JSON.stringify({ app: 'money-leak-calendar', exportedAt: NOW, ...JSON.parse(legacy) }))).toEqual({ ok: true, data: expected });
  });
  it('모르는 상태 값은 거부한다', () => {
    expect(parseBackup(toBackup(full, NOW).replace('"changed"', '"done"')).ok).toBe(false);
  });
  it('새 항목은 확인 전이고, 바꾼 상태는 저장·복원된다', () => {
    const kv = memoryKv();
    const added = addItem(emptyStore(), draft, 'id1', NOW);
    expect(added.items[0]!.status).toBe('pending');
    saveStore(kv, setItemStatus(added, 'id1', 'cancelled', NOW));
    expect(loadStore(kv).data.items[0]!.status).toBe('cancelled');
  });
  it('내용만 고치면 상태를 유지하고, 날짜가 바뀌면 확인 전으로 돌아간다', () => {
    const done = setItemStatus(addItem(emptyStore(), draft, 'id1', NOW), 'id1', 'changed', NOW);
    expect(updateItem(done, 'id1', { ...draft, memo: '메모' }, NOW).items[0]!.status).toBe('changed');
    expect(updateItem(done, 'id1', { ...draft, endDate: '2028-02-10' }, NOW).items[0]!.status).toBe('pending');
  });
});

describe('30일 이내 만료', () => {
  const today = '2027-01-01';
  it('오늘과 30일째는 넣고, 어제와 31일째는 뺀다', () => {
    const items = ['2026-12-31', '2027-01-31', '2027-01-01', '2027-02-01'].map((endDate) => money({ id: endDate, endDate }));
    expect(dueSoon(items, today).map((i) => i.endDate)).toEqual(['2027-01-01', '2027-01-31']);
  });
  it('확인 전을 먼저, 처리한 항목은 뒤에 둔다', () => {
    const items = [
      money({ id: 'a', endDate: '2027-01-05', status: 'changed' }),
      money({ id: 'b', endDate: '2027-01-20' }),
      money({ id: 'c', endDate: '2027-01-10' }),
    ];
    expect(dueSoon(items, today).map((i) => i.id)).toEqual(['c', 'b', 'a']);
  });
  it('D-day 표기', () => {
    expect(['2027-01-01', '2027-01-08', '2026-12-30'].map((d) => dday(d, today))).toEqual(['D-DAY', 'D-7', '2일 지남']);
  });
});

describe('인앱 브라우저', () => {
  it('카카오톡·네이버·인스타그램은 잡고 일반 브라우저는 잡지 않는다', () => {
    const android = 'Mozilla/5.0 (Linux; Android 15; SM-S931N) AppleWebKit/537.36 (KHTML, like Gecko)';
    expect(isInAppBrowser(`${android} Version/4.0 Chrome/140.0 Mobile Safari/537.36 KAKAOTALK 25.1.0`)).toBe(true);
    expect(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 NAVER(inapp; search; 1000)')).toBe(true);
    expect(isInAppBrowser('Mozilla/5.0 (iPhone) Mobile/15E148 Instagram 350.0')).toBe(true);
    expect(isInAppBrowser(`${android} Chrome/140.0 Mobile Safari/537.36`)).toBe(false);
  });
});
