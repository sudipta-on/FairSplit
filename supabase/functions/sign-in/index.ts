/**
 * Sign-in with a username (or a staff ID) instead of an email address.
 *
 *   POST { username, pin }       members: username + 6-digit MPIN
 *   POST { username, password }  moderators and staff: username or staff ID + password
 *
 *     →  200 { ok: true, session: { access_token, refresh_token } }
 *        401 { ok: false, error: 'invalid' }
 *        429 { ok: false, error: 'rate_limited' }
 *
 * The username is turned into the account's email here, on the server, so the browser never learns
 * whose email it is. Wrong attempts are counted per username (8 in 15 minutes locks it for a while);
 * an MPIN is also checked by the database with its own escalating lockout. "No such user" and
 * "wrong secret" get the same answer.
 *
 * An MPIN is not the account's Supabase Auth password (that is random and unknown). After the
 * database accepts the MPIN, a one-time sign-in link is generated and redeemed right here to mint
 * the session; the link never leaves this function and no email is sent.
 *
 * verify_jwt is off: callers aren't signed in yet. Signing in with an email goes straight to
 * Supabase Auth from the browser and never comes here.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

const STAFF_ID_DOMAIN = 'staff.fairsplit.internal';
const NAME = /^[a-z0-9][a-z0-9_.-]{1,39}$/;

const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGINS')?.split(',')[0]?.trim() || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' });

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return json(500, { ok: false, error: 'not_configured' });

  let username = '';
  let password = '';
  let pin: string | null = null;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    password = typeof body.password === 'string' ? body.password : '';
    pin = typeof body.pin === 'string' ? body.pin : null;
  } catch {
    return json(400, { ok: false, error: 'bad_json' });
  }
  if (!NAME.test(username)) return json(401, { ok: false, error: 'invalid' });
  if (pin !== null ? !/^\d{6}$/.test(pin) : password.length === 0 || password.length > 200)
    return json(401, { ok: false, error: 'invalid' });

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const auth = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const allowed = await db.rpc('service_login_allowed', { identifier: username });
    if (allowed.error) throw new Error('throttle_check_failed');
    if (allowed.data !== true) return json(429, { ok: false, error: 'rate_limited' });

    const fail = async () => {
      await db.rpc('service_login_result', { identifier: username, succeeded: false });
      return json(401, { ok: false, error: 'invalid' });
    };

    if (pin !== null) {
      const checked = await db.rpc('service_pin_login', { identifier: username, pin });
      if (checked.error) throw new Error('pin_check_failed');
      const result = checked.data as { status: 'ok' | 'invalid' | 'locked'; email?: string };
      if (result.status === 'locked') return json(429, { ok: false, error: 'rate_limited' });
      if (result.status !== 'ok' || !result.email) return await fail();

      const link = await db.auth.admin.generateLink({ type: 'magiclink', email: result.email });
      const tokenHash = link.data.properties?.hashed_token;
      if (link.error || !tokenHash) throw new Error('link_failed');
      const { data, error } = await auth.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
      if (error || !data.session) throw new Error('session_failed');
      await db.rpc('service_login_result', { identifier: username, succeeded: true });
      return json(200, {
        ok: true,
        session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token },
      });
    }

    const found = await db.rpc('service_email_for_login', { identifier: username });
    if (found.error) throw new Error('lookup_failed');
    const email = typeof found.data === 'string' ? found.data : `${username}@${STAFF_ID_DOMAIN}`;

    const { data, error } = await auth.auth.signInWithPassword({ email, password });
    if (error || !data.session) {
      if (error?.status === 429) return json(429, { ok: false, error: 'rate_limited' });
      return await fail();
    }
    await db.rpc('service_login_result', { identifier: username, succeeded: true });
    return json(200, {
      ok: true,
      session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token },
    });
  } catch (e) {
    console.error('sign-in failed', e);
    return json(500, { ok: false, error: 'failed' });
  }
});
