// OG 이미지(카테고리별 6장 + 기본) 생성: SVG 템플릿 → PNG (sharp). 결과물은 public/og/ 에 커밋한다.
// 사용: npx tsx scripts/make-og.ts   (한글 폰트가 설치된 환경에서 실행)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const OUT = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'public/og');
mkdirSync(OUT, { recursive: true });

const cats: Array<[string, string, string, string]> = [
  ['default', '내게 맞는 정부 지원금', '숨은 환급금까지 3초 만에 찾기', '#1c5bc4'],
  ['worker', '직장인 지원금·환급', '재직자를 위한 혜택 모아보기', '#0f766e'],
  ['business', '소상공인·사업자 지원', '자금·바우처·지원금 한눈에', '#b45309'],
  ['founder', '예비창업자 지원사업', '사업화·융자·멘토링 모아보기', '#7c3aed'],
  ['parent', '육아·학부모 지원금', '출산·양육 혜택 모아보기', '#be185d'],
  ['youth', '청년 지원금', '월세·교육·자금 혜택 모아보기', '#1d4ed8'],
  ['senior', '시니어 지원금', '어르신을 위한 혜택 모아보기', '#4d7c0f'],
];

for (const [name, title, sub, color] of cats) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="${color}"/>
  <circle cx="1000" cy="315" r="230" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="6"/>
  <circle cx="1000" cy="315" r="140" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="6"/>
  <circle cx="1000" cy="315" r="14" fill="#fff"/>
  <path d="M1000 315 L1150 190" stroke="#ffd166" stroke-width="10" stroke-linecap="round"/>
  <text x="80" y="230" font-family="Malgun Gothic, Apple SD Gothic Neo, Noto Sans CJK KR, sans-serif" font-size="30" font-weight="700" fill="#fff" fill-opacity=".85">혜택레이더</text>
  <text x="80" y="330" font-family="Malgun Gothic, Apple SD Gothic Neo, Noto Sans CJK KR, sans-serif" font-size="68" font-weight="800" fill="#fff">${title}</text>
  <text x="80" y="410" font-family="Malgun Gothic, Apple SD Gothic Neo, Noto Sans CJK KR, sans-serif" font-size="34" fill="#fff" fill-opacity=".9">${sub}</text>
  <text x="80" y="560" font-family="Malgun Gothic, Apple SD Gothic Neo, Noto Sans CJK KR, sans-serif" font-size="24" fill="#fff" fill-opacity=".75">정부·공공기관의 공식 사이트가 아닙니다</text>
</svg>`;
  writeFileSync(join(OUT, `${name}.svg`), svg);
  await sharp(Buffer.from(svg)).png().toFile(join(OUT, `${name}.png`));
  console.log('og', name);
}
