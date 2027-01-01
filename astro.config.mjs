import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

const site = process.env.PUBLIC_SITE_URL || 'https://benefit-radar.example.com';
const isProduction = process.env.SITE_ENV === 'production';

export default defineConfig({
  site,
  output: 'static',
  trailingSlash: 'never',
  build: { format: 'file' },
  integrations: [
    // 프로덕션 빌드에서만 사이트맵을 만든다 (프리뷰는 전 페이지 noindex).
    sitemap({ filter: (page) => isProduction && new URL(page).pathname !== '/404' }),
  ],
  vite: { plugins: [tailwindcss()] },
});
