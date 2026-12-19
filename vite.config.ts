/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { publicPages } from './src/app/publicPages.ts';

/**
 * Writes sitemap.xml and robots.txt into the build. Search engines need full addresses, so the
 * sitemap is written only when VITE_SITE_URL (e.g. https://fairsplit.example) is set.
 */
function sitemap(siteUrl: string): Plugin {
  const base = siteUrl.replace(/\/+$/, '');
  return {
    name: 'fairsplit-sitemap',
    apply: 'build',
    generateBundle() {
      const robots = [
        'User-agent: *',
        'Disallow: /me',
        'Disallow: /moderator',
        'Disallow: /admin',
        'Disallow: /bill/',
      ];
      if (base !== '') {
        const urls = publicPages.map((page) => `  <url><loc>${base}${page.path}</loc></url>`).join('\n');
        this.emitFile({
          type: 'asset',
          fileName: 'sitemap.xml',
          source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
        });
        robots.push('', `Sitemap: ${base}/sitemap.xml`);
      }
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: `${robots.join('\n')}\n` });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), sitemap(loadEnv(mode, process.cwd(), 'VITE_').VITE_SITE_URL ?? '')],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('./supabase/functions/_shared', import.meta.url)),
    },
  },
  build: {
    // No public source maps: the full source would be readable from the live site.
    sourcemap: false,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: [
      'src/**/*.test.{ts,tsx}',
      'supabase/functions/_shared/**/*.test.ts',
      'supabase/functions/_mail/**/*.test.ts',
    ],
    css: false,
    coverage: {
      provider: 'v8',
      include: ['supabase/functions/_shared/**/*.ts', 'src/lib/**/*.ts'],
      exclude: ['**/*.test.ts', '**/index.ts', '**/types.ts'],
      reporter: ['text', 'html'],
      thresholds: {
        // Money logic must be fully exercised (architecture §11, milestone M1).
        'supabase/functions/_shared/{money.ts,allocation/**/*.ts,ledger/**/*.ts,settlement/**/*.ts}': {
          branches: 100,
          functions: 100,
          lines: 100,
          statements: 100,
        },
        // The Sheets backup format isn't money logic; this floor stops its coverage slipping.
        'supabase/functions/_shared/sheetBackup.ts': {
          branches: 74,
          functions: 96,
          lines: 96,
          statements: 94,
        },
      },
    },
  },
}));
