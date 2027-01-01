import { describe, expect, it } from 'vitest';
import { NOINDEX_TAG, isIndexableHost, withHostNoindex } from '../src/lib/seo/host';

describe('isIndexableHost', () => {
  it('본도메인과 www 변형만 색인을 허용한다 (대소문자·포트·끝점 무시)', () => {
    for (const h of ['mybenefitradar.com', 'www.mybenefitradar.com', 'MYBENEFITRADAR.COM', 'mybenefitradar.com:443', 'mybenefitradar.com.']) {
      expect(isIndexableHost(h)).toBe(true);
    }
  });

  it('workers.dev·프리뷰·비슷한 이름의 다른 도메인은 색인을 막는다', () => {
    for (const h of [
      'benefit-radar.hyetaek-radar.workers.dev',
      'benefit-radar-preview.hyetaek-radar.workers.dev',
      'hyetaek-radar.hyetaek-radar.workers.dev',
      'mybenefitradar.com.evil.example',
      'evilmybenefitradar.com',
      'localhost:4321',
      '',
    ]) {
      expect(isIndexableHost(h)).toBe(false);
    }
  });

  it('SITE_URL 을 바꾸면 그 호스트가 기준이 된다', () => {
    expect(isIndexableHost('staging.example.com', 'https://staging.example.com')).toBe(true);
    expect(isIndexableHost('mybenefitradar.com', 'https://staging.example.com')).toBe(false);
    // 잘못된 SITE_URL 이면 아무 호스트도 색인 허용하지 않는다 (막는 쪽으로 실패)
    expect(isIndexableHost('mybenefitradar.com', 'not a url')).toBe(false);
  });
});

describe('withHostNoindex', () => {
  const html = () => new Response('<html>ok</html>', { status: 200, headers: { 'content-type': 'text/html' } });

  it('workers.dev 응답에 X-Robots-Tag: noindex, nofollow 를 붙이고 본문·상태는 그대로 둔다', async () => {
    const res = withHostNoindex(html(), 'benefit-radar.hyetaek-radar.workers.dev');
    expect(res.status).toBe(200);
    expect(res.headers.get('x-robots-tag')).toBe(NOINDEX_TAG);
    expect(res.headers.get('content-type')).toBe('text/html');
    expect(await res.text()).toBe('<html>ok</html>');
  });

  it('본도메인 응답은 건드리지 않는다', () => {
    for (const h of ['mybenefitradar.com', 'www.mybenefitradar.com']) {
      expect(withHostNoindex(html(), h).headers.get('x-robots-tag')).toBeNull();
    }
  });

  it('이미 있는 X-Robots-Tag 는 더 강한 값으로 덮는다', () => {
    const res = withHostNoindex(new Response('x', { status: 503, headers: { 'x-robots-tag': 'noindex' } }), 'x.workers.dev');
    expect(res.headers.get('x-robots-tag')).toBe(NOINDEX_TAG);
  });

  it('본문이 없어야 하는 204 응답도 오류 없이 헤더를 붙인다', () => {
    const res = withHostNoindex(new Response(null, { status: 204 }), 'x.workers.dev');
    expect(res.status).toBe(204);
    expect(res.headers.get('x-robots-tag')).toBe(NOINDEX_TAG);
    expect(res.body).toBeNull();
  });
});
