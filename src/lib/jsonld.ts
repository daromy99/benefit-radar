import type { Grant } from './schema';
import { SITE_NAME, SITE_URL, absoluteUrl } from './site';

type Json = Record<string, unknown>;

export function websiteLd(): Json {
  return { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url: SITE_URL, inLanguage: 'ko-KR' };
}

export function organizationLd(): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    url: SITE_URL,
    description: '정부·지자체 지원사업과 숨은 환급금 정보를 정리해 공식 신청처로 연결하는 비공식 정보 사이트',
  };
}

export function breadcrumbLd(items: Array<{ name: string; path: string }>): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.name,
      item: absoluteUrl(it.path),
    })),
  };
}

export function grantLd(g: Grant, path: string): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: g.title,
    url: absoluteUrl(path),
    inLanguage: 'ko-KR',
    datePublished: g.firstSeenAt,
    dateModified: g.verifiedAt,
    about: {
      '@type': 'GovernmentService',
      name: g.title,
      description: g.benefit.headline,
      provider: { '@type': 'GovernmentOrganization', name: g.agency },
      areaServed: g.regions.includes('전국')
        ? { '@type': 'Country', name: '대한민국' }
        : g.regions.map((r) => ({ '@type': 'AdministrativeArea', name: r })),
    },
  };
}

export function faqLd(faq: Array<{ q: string; a: string }>): Json | null {
  if (!faq.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };
}
