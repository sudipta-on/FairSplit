/**
 * Changes to the signed-in person's own sign-in details. Every action is confirmed on the server
 * with their current password or MPIN first (except the email code step, which checks the code).
 *
 *   set_pin        { current, newPin }       Sets or changes the 6-digit MPIN. Returns the username
 *                                            to sign in with (one is created if missing).
 *   set_password   { current, newPassword }  Sets or changes the password (12+ characters, mixed
 *                                            case, a number and a symbol).
 *   email_start    { current, email }        Sends a 6-digit code to the new address.
 *   email_resend   {}                        Sends a new code to the address of the pending change
 *                                            (started within the last hour with the current secret).
 *   email_confirm  { code }                  Checks the code and switches the sign-in email.
 *
 * verify_jwt is on. The caller is identified from their session, never from the request body.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import { flushOutbox } from '../_mail/mail.ts';
import { verifyCaller } from '../_auth/accounts.ts';

const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGINS')?.split(',')[0]?.trim() || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } });

const invalid = (message: string) => json(422, { ok: false, error: 'invalid', message });

/** Same rules as passwordProblem() in the app. */
function passwordProblem(p: string): string | null {
  if (p.length < 12 || p.length > 200) return 'Use 12 to 200 characters.';
  if (!/[a-z]/.test(p) || !/[A-Z]/.test(p)) return 'Use both upper and lower case letters.';
  if (!/\d/.test(p)) return 'Add at least one number.';
  if (!/[^A-Za-z0-9]/.test(p)) return 'Add at least one symbol.';
  return null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' });

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = req.headers.get('Authorization');
  if (!url || !anonKey || !serviceKey) return json(500, { ok: false, error: 'not_configured' });
  if (!authorization) return json(401, { ok: false, error: 'unauthorized' });

  const caller = createClient(url, anonKey, {
    auth: { persistSession: false },
    global: { headers: { Authorization: authorization } },
  });
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json(400, { ok: false, error: 'bad_json' });
  }

  const me = await caller.auth.getUser();
  if (me.error || !me.data.user) return json(401, { ok: false, error: 'unauthorized' });
  const user = me.data.user;

  /** Checks the current password or MPIN; returns a response when it fails. */
  const confirm = async (): Promise<Response | null> => {
    const secret = typeof body.current === 'string' ? body.current : '';
    const check = await verifyCaller(db, { url, anonKey }, user, secret);
    if (check === 'locked')
      return json(429, {
        ok: false,
        error: 'rate_limited',
        message: 'Too many wrong attempts. Try again later.',
      });
    if (check !== 'ok')
      return json(403, {
        ok: false,
        error: 'wrong_secret',
        message: "That isn't your current password or MPIN.",
      });
    return null;
  };

  try {
    switch (body.action) {
      case 'set_pin': {
        const pin = typeof body.newPin === 'string' ? body.newPin : '';
        if (!/^\d{6}$/.test(pin)) return invalid('Enter 6 digits for your new MPIN.');
        const refused = await confirm();
        if (refused) return refused;
        const set = await db.rpc('service_set_own_pin', { target_user: user.id, pin });
        if (set.error) return invalid(set.error.message);
        return json(200, { ok: true, username: set.data as string });
      }

      case 'set_password': {
        const password = typeof body.newPassword === 'string' ? body.newPassword : '';
        const problem = passwordProblem(password);
        if (problem) return invalid(problem);
        const refused = await confirm();
        if (refused) return refused;
        const updated = await db.auth.admin.updateUserById(user.id, { password });
        if (updated.error) {
          const code = (updated.error as { code?: string }).code;
          if (code === 'same_password') return invalid('Choose a password you haven’t used here before.');
          if (code === 'weak_password')
            return invalid('That password is too weak. Make it longer or less common.');
          throw updated.error;
        }
        // Clears a staff account's "temporary password" flag, if it has one.
        await caller.rpc('complete_password_change');
        return json(200, { ok: true });
      }

      case 'email_start': {
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        if (!email) return invalid('Enter your email address.');
        const refused = await confirm();
        if (refused) return refused;
        const started = await db.rpc('service_start_email_change', {
          target_user: user.id,
          new_email: email,
        });
        if (started.error) return invalid(started.error.message);
        const mail = await flushOutbox(db, 5);
        return json(200, { ok: true, mail });
      }

      case 'email_resend': {
        const pending = await db.rpc('service_pending_email', { target_user: user.id });
        if (pending.error) throw pending.error;
        if (typeof pending.data !== 'string' || pending.data === '')
          return invalid('Start again: enter the email address and your current password or MPIN.');
        const started = await db.rpc('service_start_email_change', {
          target_user: user.id,
          new_email: pending.data,
        });
        if (started.error) return invalid(started.error.message);
        const mail = await flushOutbox(db, 5);
        return json(200, { ok: true, mail, email: pending.data });
      }

      case 'email_confirm': {
        const code = typeof body.code === 'string' ? body.code.trim() : '';
        if (!/^\d{6}$/.test(code)) return invalid('Enter the 6-digit code from the email.');
        const checked = await db.rpc('service_confirm_email_change', { target_user: user.id, code });
        if (checked.error) throw checked.error;
        const result = checked.data as { status: 'ok' | 'wrong' | 'expired' | 'locked'; email?: string };
        if (result.status === 'wrong')
          return invalid('That code isn’t right. Check the email and try again.');
        if (result.status === 'locked') return invalid('Too many wrong codes. Ask for a new one.');
        if (result.status !== 'ok' || !result.email)
          return invalid('That code has expired. Ask for a new one.');
        const updated = await db.auth.admin.updateUserById(user.id, {
          email: result.email,
          email_confirm: true,
        });
        if (updated.error) {
          console.error('email update failed', updated.error);
          return invalid('That email could not be saved. It may already be in use.');
        }
        await db.rpc('service_finish_email_change', { target_user: user.id, new_email: result.email });
        return json(200, { ok: true, email: result.email });
      }

      default:
        return json(400, { ok: false, error: 'unknown_action' });
    }
  } catch (e) {
    console.error('account-actions failed', e);
    return json(500, {
      ok: false,
      error: 'failed',
      message: 'Something went wrong on the server. Try again.',
    });
  }
});
