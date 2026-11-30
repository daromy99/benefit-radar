// 수동 벤치마크: `npm run build` 후 `npm run bench:mcp`. dist/mcp-data 를 읽어 질의별 cold/warm 시간을 출력한다.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { addDays, todayKST } from '../src/lib/date';
import { listUrgentDeadlines, searchBenefits } from '../src/lib/mcp/search';
import type { SearchParams } from '../src/lib/mcp/search';
import { createStore } from '../src/lib/mcp/store';
import type { FetchAsset, Store } from '../src/lib/mcp/store';

const root = join(process.cwd(), 'dist', 'mcp-data');
const fetchAsset: FetchAsset = async (path) => {
  try {
    return new Response(await readFile(join(root, path.replace(/^\/mcp-data\//, ''))), { status: 200 });
  } catch {
    return new Response('not found', { status: 404 });
  }
};

const meta = JSON.parse(await readFile(join(root, 'meta.json'), 'utf8')) as { builtAt: string; total: number };
const today = todayKST();
console.log(`dist/mcp-data: builtAt=${meta.builtAt} total=${meta.total} today=${today}\n`);

type Q = { name: string; run: (store: Store) => Promise<number> };
const search =
  (p: Omit<SearchParams, 'limit'>): Q['run'] =>
  async (s) =>
    (await searchBenefits(s, { ...p, limit: 10 }, today)).items.length;

const queries: Q[] = [
  { name: '키워드 "청년 월세"', run: search({ keyword: '청년 월세' }) },
  { name: '지역 서울 + 청년', run: search({ region: '서울', category: 'youth' }) },
  { name: '대상 founder 만', run: search({ category: 'founder' }) },
  { name: '세종 + startup + "융자"', run: search({ region: '세종', category: 'startup', keyword: '융자' }) },
  { name: 'deadline_before = today+14', run: search({ deadlineBefore: addDays(today, 14) }) },
  { name: 'list_urgent_deadlines 7', run: async (s) => (await listUrgentDeadlines(s, 7, today)).length },
];

const rows: string[] = ['| 질의 | 결과 | cold ms | warm avg ms (20회) |', '|---|---|---|---|'];
for (const q of queries) {
  const store = createStore(fetchAsset, new Map());
  let t = performance.now();
  const n = await q.run(store);
  const coldMs = performance.now() - t;
  t = performance.now();
  for (let i = 0; i < 20; i++) await q.run(store);
  const warmMs = (performance.now() - t) / 20;
  rows.push(`| ${q.name} | ${n} | ${coldMs.toFixed(2)} | ${warmMs.toFixed(2)} |`);
}
console.log(rows.join('\n'));
