import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * vercel.json's Content-Security-Policy allows the inline theme script in index.html by its hash.
 * Editing that script changes the hash, and the site would then block it in production.
 */
describe('vercel.json security headers', () => {
  const html = readFileSync('index.html', 'utf8');
  const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  const csp =
    config.headers.find((h) => h.source === '/(.*)')?.headers.find((h) => h.key === 'Content-Security-Policy')
      ?.value ?? '';

  it('allows every inline script in index.html by its hash', () => {
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? '');
    expect(inline.length).toBeGreaterThan(0);
    for (const body of inline) {
      const hash = `'sha256-${createHash('sha256').update(body).digest('base64')}'`;
      expect(csp, 'Update the sha256 in vercel.json to match index.html').toContain(hash);
    }
  });

  it('keeps the policy strict', () => {
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  });
});
