import { describe, expect, it } from 'vitest';
import { OTHER_SERVICES, OTHER_SERVICES_TITLE } from '../src/lib/other-services';

describe('other-services 데이터', () => {
  it('4개 서비스가 https 주소와 겹치지 않는 id 를 가진다', () => {
    expect(OTHER_SERVICES_TITLE).toBe('도도넥스트의 다른 서비스');
    expect(OTHER_SERVICES).toHaveLength(4);
    expect(new Set(OTHER_SERVICES.map((s) => s.id)).size).toBe(4);
    expect(new Set(OTHER_SERVICES.map((s) => s.href)).size).toBe(4);
    for (const s of OTHER_SERVICES) {
      expect(new URL(s.href).protocol).toBe('https:');
      expect(s.description.trim().length).toBeGreaterThan(10);
      expect(s.mark.length).toBeGreaterThan(0);
    }
  });
});
