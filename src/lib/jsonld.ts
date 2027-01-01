import { type Guide, guidePath } from './guides';
import { OPERATOR_NAME, SITE_DESCRIPTION, SITE_NAME, SITE_URL, absoluteUrl } from './site';

type Json = Record<string, unknown>;

export function websiteLd(): Json {
  return { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url: SITE_URL, inLanguage: 'ko-KR' };
}

export function webApplicationLd(): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: SITE_NAME,
    url: SITE_URL,
    description: SITE_DESCRIPTION,
    applicationCategory: 'FinanceApplication',
    operatingSystem: 'Any',
    inLanguage: 'ko-KR',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'KRW' },
    publisher: { '@type': 'Organization', name: OPERATOR_NAME },
  };
}

export function faqLd(items: ReadonlyArray<{ q: string; a: string }>): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
  };
}

export function articleLd(guide: Guide): Json {
  const url = absoluteUrl(guidePath(guide.slug));
  const org = { '@type': 'Organization', name: OPERATOR_NAME, url: SITE_URL };
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: guide.title,
    description: guide.description,
    image: absoluteUrl('/og/default.png'),
    datePublished: guide.published,
    dateModified: guide.last_verified,
    inLanguage: 'ko-KR',
    mainEntityOfPage: url,
    author: org,
    publisher: org,
  };
}

/** 화면의 이동 경로(Breadcrumbs)와 같은 배열을 받는다. href 가 없는 마지막 항목은 현재 페이지다. */
export function breadcrumbLd(items: ReadonlyArray<{ name: string; href?: string }>, currentPath: string): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(({ name, href }, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      item: absoluteUrl(href ?? currentPath),
    })),
  };
}
