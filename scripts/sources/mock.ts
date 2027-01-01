import { buildSampleRaw, type MockRaw } from '../fixtures/sample-grants';
import { mapAudiences, mapBenefitTypes, mapRegions, parsePeriod } from '../lib/normalize';
import type { GrantDraft, SourceAdapter } from './types';

/** 날짜 오프셋 기반 샘플 소스. 실제 파이프라인(정규화→그룹화→AI→저장)을 그대로 통과시킨다. */
export const mockAdapter: SourceAdapter<MockRaw> = {
  id: 'mock',
  sources: ['sample'],
  gate: () => ({ enabled: true }),

  async fetchList(ctx) {
    return { items: buildSampleRaw(ctx.today), apiCalls: 0 };
  },

  toDraft(raw, ctx): GrantDraft {
    const { regions, regionDetail } = mapRegions(raw.regionText);
    const base = `https://www.example.com/sample/${raw.id}`;
    return {
      source: 'sample',
      sourceId: raw.id,
      sourceUrl: base,
      applyUrl: raw.hasApplyUrl ? `${base}/apply` : null,
      title: raw.title,
      agency: raw.agency,
      audiences: mapAudiences(raw.targetText),
      regions,
      regionDetail,
      benefitTypes: mapBenefitTypes(raw.supportTypeText),
      benefit: { headline: raw.support, amountText: raw.amountText },
      period: parsePeriod(raw.periodText, ctx.today),
      sections: {
        target: raw.targetText,
        support: raw.support,
        exclusions: raw.exclusions,
        documents: raw.documents,
        howTo: raw.howTo,
      },
      isSample: true,
    };
  },
};
