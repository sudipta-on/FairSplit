#!/usr/bin/env node
/**
 * Fails the build if anything that looks like a server-side secret ends up in the browser bundle.
 * Usage: node scripts/scan-bundle-secrets.mjs dist
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.argv[2] ?? 'dist';

const rules = [
  { name: 'Supabase secret key', pattern: /sb_secret_[A-Za-z0-9_-]{10,}/ },
  // The bare word also appears in library documentation comments, which only survive in source maps.
  { name: 'service_role reference', pattern: /service_role/, skipSourceMaps: true },
  { name: 'PEM private key', pattern: /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/ },
  { name: 'Google service-account key', pattern: /"private_key_id"\s*:/ },
  { name: 'Resend API key', pattern: /\bre_[A-Za-z0-9]{8}_[A-Za-z0-9]{16,}/ },
];

/** Legacy Supabase keys are JWTs; the anon one is public, the service_role one is not. */
const jwtPattern = /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;

function* files(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (/\.(js|mjs|css|html|json|map|txt|webmanifest)$/.test(entry)) yield path;
  }
}

const findings = [];
for (const file of files(root)) {
  const text = readFileSync(file, 'utf8');
  for (const rule of rules) {
    if (rule.skipSourceMaps && file.endsWith('.map')) continue;
    if (rule.pattern.test(text)) findings.push(`${relative(root, file)}: ${rule.name}`);
  }
  for (const match of text.matchAll(jwtPattern)) {
    try {
      const payload = JSON.parse(Buffer.from(match[0].split('.')[1], 'base64url').toString('utf8'));
      if (payload.role !== 'anon') findings.push(`${relative(root, file)}: JWT with role "${payload.role}"`);
    } catch {
      // Not a decodable JWT; ignore.
    }
  }
}

if (findings.length > 0) {
  console.error(
    'Secret scan failed — these must never ship to the browser:\n' +
      findings.map((f) => `  - ${f}`).join('\n'),
  );
  process.exit(1);
}
console.log(`Secret scan passed (${root}).`);
