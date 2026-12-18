import type { Grant, Refund } from './schema';
import { BENEFIT_LABELS } from './labels';
import { officialSourceUrl } from './source-link';
import { displayAudiences } from './audience';
import { displayBenefitHeadline } from './benefit-headline';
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

export function governmentServiceLd(opts: {
  name: string;
  description: string;
  agency: string;
  regions?: readonly string[];
  serviceUrl: string;
  audienceTypes?: string[];
  serviceTypes?: string[];
  url?: string;
}): Json {
  const regions = opts.regions ?? [];
  const out: Json = {
    '@type': 'GovernmentService',
    name: opts.name,
    description: opts.description,
    provider: { '@type': 'GovernmentOrganization', name: opts.agency },
    areaServed:
      regions.length === 0 || regions.includes('전국')
        ? { '@type': 'Country', name: '대한민국' }
        : regions.map((r) => ({ '@type': 'AdministrativeArea', name: r })),
    availableChannel: { '@type': 'ServiceChannel', serviceUrl: opts.serviceUrl },
  };
  if (opts.audienceTypes?.length) out.audience = { '@type': 'Audience', audienceType: opts.audienceTypes.join(', ') };
  if (opts.serviceTypes?.length) out.serviceType = opts.serviceTypes.join(', ');
  if (opts.url) out.url = opts.url;
  return out;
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
    isBasedOn: officialSourceUrl(g),
    about: governmentServiceLd({
      name: g.title,
      description: displayBenefitHeadline(g) || g.benefit.headline,
      agency: g.agency,
      regions: g.regions,
      serviceUrl: g.applyUrl ?? officialSourceUrl(g),
      audienceTypes: displayAudiences(g),
      serviceTypes: g.benefitTypes.map((t) => BENEFIT_LABELS[t]),
    }),
  };
}

export const REFUND_FAQ_QUESTIONS = {
  eligibility: '누가 받을 수 있나요?',
  howTo: '어떻게 조회·신청하나요?',
  cautions: '주의할 점은 무엇인가요?',
} as const;

export function refundFaq(r: Refund): Array<{ q: string; a: string }> {
  return [
    { q: REFUND_FAQ_QUESTIONS.eligibility, a: r.eligibility },
    { q: REFUND_FAQ_QUESTIONS.howTo, a: r.howTo.map((s, i) => `${i + 1}. ${s}`).join(' ') },
    { q: REFUND_FAQ_QUESTIONS.cautions, a: r.cautions },
  ];
}

export function refundLd(r: Refund, path: string): Json {
  const ld: Json = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: r.title,
    url: absoluteUrl(path),
    inLanguage: 'ko-KR',
    dateModified: r.updatedAt,
    description: r.summary,
  };
  if (r.reviewStatus === 'verified') {
    ld.about = governmentServiceLd({ name: r.title, description: r.summary, agency: r.agency, serviceUrl: r.officialUrl });
  }
  return ld;
}

export function refundsItemListLd(items: Array<{ slug: string; data: Refund }>): Json | null {
  const verified = items.filter((i) => i.data.reviewStatus === 'verified');
  if (!verified.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: verified.map((i, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: i.data.title,
      url: absoluteUrl(`/refunds/${i.slug}`),
    })),
  };
}

export function collectionPageLd(opts: {
  name: string;
  description: string;
  path: string;
  items?: Array<{ name: string; path: string }>;
}): Json {
  const ld: Json = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: opts.name,
    description: opts.description,
    url: absoluteUrl(opts.path),
    inLanguage: 'ko-KR',
  };
  if (opts.items?.length) {
    ld.mainEntity = {
      '@type': 'ItemList',
      numberOfItems: opts.items.length,
      itemListElement: opts.items.map((it, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: it.name,
        url: absoluteUrl(it.path),
      })),
    };
  }
  return ld;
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

export function articleLd(opts: { title: string; description: string; path: string; publishedAt: string; updatedAt: string }): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: opts.title,
    description: opts.description,
    inLanguage: 'ko-KR',
    datePublished: opts.publishedAt,
    dateModified: opts.updatedAt,
    mainEntityOfPage: absoluteUrl(opts.path),
    author: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
  };
}
