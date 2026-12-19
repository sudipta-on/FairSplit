/**
 * Public "request a new group" endpoint (docs/ARCHITECTURE.md §9.1).
 *
 * Browser → this function (no sign-in needed) → group_creation_requests + email_outbox
 *         → mail worker (../_mail/mail.ts) → Apps Script relay → the Apps Script owner's inbox.
 *
 * Abuse controls: strict validation, a hidden honeypot field, and per-IP and global rate limits.
 * The client IP is stored only as a salted SHA-256 hash.
 *
 * Secrets (Edge Function secrets, never in the repo or the browser):
 *   APPS_SCRIPT_URL     the Apps Script web app's /exec URL (optional: without it, mail stays queued)
 *   APPS_SCRIPT_SECRET  shared HMAC secret, also set in the script's Script Properties
 *   IP_HASH_SALT        random string for hashing IPs
 *   ALLOWED_ORIGINS     comma-separated origins allowed to call this (default: any, for development)
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import { flushOutbox } from '../_mail/mail.ts';

const PER_IP_PER_HOUR = 3;
const GLOBAL_PER_DAY = 50;
const MAX_BODY_BYTES = 8_000;
interface GroupRequest {
  fullName: string;
  email: string;
  groupName: string;
  /** Why they need the group, or anything else for the administrator. Optional. */
  message: string | null;
}

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed = (Deno.env.get('ALLOWED_ORIGINS') ?? '*').split(',').map((o) => o.trim());
  const allow = allowed.includes('*')
    ? '*'
    : origin && allowed.includes(origin)
      ? origin
      : (allowed[0] ?? '');
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function json(status: number, body: unknown, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
  });
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed.length === 0 || trimmed.length > max ? null : trimmed;
}

/** Returns field errors keyed by form field, or the cleaned request. */
function validate(
  input: Record<string, unknown>,
): { errors: Record<string, string> } | { value: GroupRequest } {
  const errors: Record<string, string> = {};
  const fullName = text(input.fullName, 80);
  if (!fullName || fullName.length < 2) errors.fullName = 'Enter your name.';
  const email = text(input.email, 254)?.toLowerCase() ?? null;
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Enter a valid email address.';
  const groupName = text(input.groupName, 60);
  if (!groupName || groupName.length < 2) errors.groupName = 'Give the group a name.';
  const rawMessage = typeof input.message === 'string' ? input.message.trim() : '';
  if (rawMessage.length > 1000) errors.message = 'Keep the note under 1,000 characters.';
  const message = rawMessage === '' ? null : rawMessage;

  if (Object.keys(errors).length > 0 || !fullName || !email || !groupName) return { errors };
  return { value: { fullName, email, groupName, message } };
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' }, origin);

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return json(413, { ok: false, error: 'too_large' }, origin);
  let input: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) throw new Error('not an object');
    input = parsed as Record<string, unknown>;
  } catch {
    return json(400, { ok: false, error: 'bad_json' }, origin);
  }

  // Honeypot: people never see this field; bots fill it. Answer as if it worked.
  if (typeof input.website === 'string' && input.website.trim() !== '') {
    return json(200, { ok: true, reference: 'RECEIVED', emailed: false }, origin);
  }

  const checked = validate(input);
  if ('errors' in checked) return json(422, { ok: false, error: 'invalid', fields: checked.errors }, origin);
  const request = checked.value;

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return json(500, { ok: false, error: 'not_configured' }, origin);
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]?.trim() || 'unknown';
  const ipHash = await sha256Hex(`${Deno.env.get('IP_HASH_SALT') ?? url}:${ip}`);

  const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
  const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
  const [perIp, global] = await Promise.all([
    db
      .from('group_creation_requests')
      .select('id', { count: 'exact', head: true })
      .eq('ip_hash', ipHash)
      .gte('created_at', hourAgo),
    db.from('group_creation_requests').select('id', { count: 'exact', head: true }).gte('created_at', dayAgo),
  ]);
  if (perIp.error || global.error) return json(500, { ok: false, error: 'unavailable' }, origin);
  if ((perIp.count ?? 0) >= PER_IP_PER_HOUR || (global.count ?? 0) >= GLOBAL_PER_DAY) {
    return json(429, { ok: false, error: 'rate_limited' }, origin);
  }

  const inserted = await db
    .from('group_creation_requests')
    .insert({
      full_name: request.fullName,
      email: request.email,
      group_name: request.groupName,
      message: request.message,
      ip_hash: ipHash,
    })
    .select('id')
    .single();
  if (inserted.error) return json(500, { ok: false, error: 'unavailable' }, origin);

  const id = inserted.data.id as string;
  const reference = id.slice(0, 8).toUpperCase();

  // Queue the admin notification, then try to send it now. If the relay is down or not set up yet,
  // it stays queued and the admin console (or the next request) sends it later.
  await db.from('email_outbox').insert({
    to_email: 'owner',
    template: 'group_request',
    data: { requestId: id, reference },
    priority: 2,
    idempotency_key: `group_request:${id}`,
  });
  const mail = await flushOutbox(db, 5).catch(() => null);
  const emailed = (mail?.sent ?? 0) > 0;

  return json(200, { ok: true, reference, emailed }, origin);
});
