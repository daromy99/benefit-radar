// 정적 에셋(/mcp-data/*) 읽기 계층. 경로별 Promise 를 isolate 단위로 캐시한다.
import type { Detail, Meta, RefundDoc } from './types';

export type FetchAsset = (path: string) => Promise<Response>;

export interface Store {
  meta(): Promise<Meta>;
  text(path: string): Promise<string>;
  bucket(n: number): Promise<Detail[]>;
  refunds(): Promise<RefundDoc[]>;
}

const sharedModuleCache = new Map<string, Promise<unknown>>();

export function createStore(
  fetchAsset: FetchAsset,
  cache: Map<string, Promise<unknown>> = sharedModuleCache,
): Store {
  function load<T>(path: string, parse: (r: Response) => Promise<T>): Promise<T> {
    const hit = cache.get(path) as Promise<T> | undefined;
    if (hit) return hit;
    const p = (async () => {
      const res = await fetchAsset(`/mcp-data/${path}`);
      if (!res.ok) throw new Error(`asset fetch failed: ${path} (${res.status})`);
      return parse(res);
    })();
    cache.set(path, p);
    p.catch(() => {
      if (cache.get(path) === p) cache.delete(path);
    });
    return p;
  }
  return {
    meta: () => load('meta.json', (r) => r.json() as Promise<Meta>),
    text: (path) => load(path, (r) => r.text()),
    bucket: (n) => load(`d/${n}.json`, (r) => r.json() as Promise<Detail[]>),
    refunds: () => load('refunds.json', (r) => r.json() as Promise<RefundDoc[]>),
  };
}
