// 가이드 자동 초안: 아직 가이드로 다루지 않은 지원금 주제를 골라 src/content/guides/ 에 초안 .md 를 만든다.
// 사용: tsx scripts/draft-guides.ts [--max=2] [--dry-run] [--report=PATH]
// - GEMINI_API_KEY 가 없으면 아무것도 쓰지 않고 정상 종료한다 (키 없이도 워크플로가 실패하지 않게).
// - 변경은 파일로만 남긴다. 커밋·PR 생성은 워크플로(peter-evans/create-pull-request)가 한다.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { todayKST } from '../src/lib/date';
import { GuideSchema } from '../src/lib/schema';
import { GeminiProvider } from './ai/gemini';
import {
  GUIDE_SYSTEM_PROMPT,
  buildGuidePrompt,
  pickRelated,
  pickTopics,
  serializeGuide,
  sourceText,
  staleGuides,
  validateDraft,
  draftModelName,
  type ExistingGuide,
} from './lib/guide-draft';
import { readGrants } from './lib/store';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const GUIDES_DIR = join(ROOT, 'src/content/guides');
// 검증 미달(글자수·구조)이 잦아 한 번 더 시도한다. 실패 피드백을 다음 시도 프롬프트에 넣어 재작성한다.
const MAX_ATTEMPTS = 3;

function arg(name: string): string | undefined {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
}

function loadGuides(): ExistingGuide[] {
  return readdirSync(GUIDES_DIR)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const raw = readFileSync(join(GUIDES_DIR, f), 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
      const m = raw.match(/^---\n([\s\S]*?)\n---/);
      if (!m) throw new Error(`${f}: 프런트매터가 없습니다`);
      const d = GuideSchema.parse(parse(m[1]));
      return { id: f.replace(/\.md$/, ''), title: d.title, category: d.category, order: d.order, updatedAt: d.updatedAt, grantKeywords: d.grantKeywords };
    });
}

async function main(): Promise<void> {
  const max = Math.max(1, Math.min(5, Number(arg('max') ?? process.env.DRAFT_MAX ?? 2) || 2));
  const dryRun = process.argv.includes('--dry-run');
  const reportPath = arg('report');
  const today = todayKST();
  const existing = loadGuides();
  const grants = readGrants(join(ROOT, 'src/content/grants'));
  const topics = pickTopics(grants, existing, today, max);
  const stale = staleGuides(existing, today);

  const lines: string[] = [];
  const log = (m: string) => {
    console.log(m);
  };
  const apiKey = process.env.GEMINI_API_KEY;
  // 초안은 sync-grants 와 다른 모델을 쓴다 (상위 Flash — 1,500자 분량 확보). DRAFT_GEMINI_MODEL 로 교체 가능.
  const model = draftModelName();
  const drafted: string[] = [];

  log(`가이드 ${existing.length}편, 공고 ${grants.length}건, 미다룬 주제 후보 ${topics.length}개 (모델 ${model})`);
  if (!apiKey) {
    log('::notice::GEMINI_API_KEY 가 없어 초안 생성을 건너뜁니다.');
  } else if (!topics.length) {
    log('새로 다룰 주제가 없습니다.');
  } else {
    const ai = new GeminiProvider(apiKey, { model });
    const slugs = new Set(existing.map((g) => g.id));
    const titles = new Set(existing.map((g) => g.title));
    const refundSlugs = new Set(readdirSync(join(ROOT, 'src/content/refunds')).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, '')));
    let order = Math.max(0, ...existing.map((g) => g.order));

    for (const topic of topics) {
      const source = sourceText(topic.grants);
      let feedback: string[] = [];
      let ok = false;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS && !ok; attempt++) {
        let raw: unknown;
        try {
          // 상위 Flash 모델은 thinking 토큰도 출력 상한에 포함된다. 1,500자 본문+구조가 잘리지 않게 여유를 둔다.
          raw = await ai.generateJson(GUIDE_SYSTEM_PROMPT, buildGuidePrompt(topic, existing, feedback), 16384);
        } catch (e) {
          feedback = [`생성 실패: ${(e as Error).message}`];
          log(`  [${topic.label}] 시도 ${attempt} 실패: ${(e as Error).message}`);
          continue;
        }
        const category = String((raw as { category?: unknown })?.category ?? '');
        const res = validateDraft(raw, {
          today,
          existingSlugs: slugs,
          existingTitles: titles,
          refundSlugs,
          nextOrder: order + 1,
          related: pickRelated(existing, category),
          source,
        });
        if (!res.ok || !res.guide || !res.slug || !res.body) {
          feedback = res.errors;
          log(`  [${topic.label}] 시도 ${attempt} 검증 실패: ${res.errors.join('; ')}`);
          continue;
        }
        const file = join(GUIDES_DIR, `${res.slug}.md`);
        if (!dryRun) {
          mkdirSync(GUIDES_DIR, { recursive: true });
          if (existsSync(file)) throw new Error(`이미 존재: ${file}`);
          writeFileSync(file, serializeGuide(res.guide, res.body), 'utf8');
        }
        slugs.add(res.slug);
        titles.add(res.guide.title);
        order += 1;
        drafted.push(`- \`${res.slug}.md\` — ${res.guide.title} (근거 공고 ${topic.grants.length}건: ${topic.grants.slice(0, 3).map((g) => g.id).join(', ')})`);
        log(`  [${topic.label}] 초안 생성: ${res.slug}`);
        ok = true;
      }
      if (!ok) lines.push(`- 건너뜀: ${topic.label} (검증 통과 실패: ${feedback.join('; ').slice(0, 200)})`);
    }
  }

  const report = [
    '## 자동 가이드 초안',
    '',
    `\`scripts/draft-guides.ts\` 가 수집된 공고(\`src/content/grants\`)에서 아직 가이드로 다루지 않은 주제를 골라 Gemini(\`${model}\`) 로 초안을 만들었습니다.`,
    '**머지 전에 사람이 반드시 사실관계(금액·기한·자격)를 공식 공고와 대조하고 문장을 다듬어 주세요.** 초안은 원문 자료에 없는 두 자리 이상 숫자를 자동으로 걸러내지만, 서술의 정확성까지 보장하지는 않습니다.',
    '',
    '### 새 초안',
    ...(drafted.length ? drafted : ['- 없음']),
    ...(lines.length ? ['', '### 건너뛴 주제', ...lines] : []),
    '',
    `### ${90}일 넘게 갱신하지 않은 기존 가이드 (업데이트 검토 후보)`,
    ...(stale.length ? stale.slice(0, 10).map((g) => `- \`${g.id}\` — 마지막 갱신 ${g.updatedAt}`) : ['- 없음']),
    '',
  ].join('\n');
  if (reportPath) writeFileSync(reportPath, report, 'utf8');
  if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, `drafted=${drafted.length}\n`, { flag: 'a' });
  log(`완료: 초안 ${drafted.length}편${dryRun ? ' (dry-run, 파일 미저장)' : ''}`);
  if (drafted.length === 0) {
    // 워크플로는 0편이어도 성공으로 끝나 조용히 지나간다 → Actions 로그에 경고로 남긴다.
    log('::warning::초안 생성 0편 (검증 기준 미달 등) — 위 로그의 시도별 실패 사유를 확인하세요.');
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
