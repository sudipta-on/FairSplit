/**
 * Moderator actions that need the service role (sign-in accounts for members):
 *
 *   add_member   { groupId, name, email?, role, share }
 *                Adds the member through moderator_add_member (which checks the caller moderates the
 *                group), then gives them a sign-in: a username and a temporary MPIN. With an email
 *                the MPIN is emailed; without one it is returned once, for the moderator to share.
 *   setup_login  { memberId }            Gives an existing member without a sign-in one (as above).
 *   reset_login  { memberId, secret }    Two-step reset: `secret` is the moderator's own password or
 *                MPIN, checked here on the server first. Then the member gets a new temporary MPIN.
 *
 * verify_jwt is on, and every permission check runs in the database as the caller.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import { flushOutbox } from '../_mail/mail.ts';
import { resetMemberLogin, setupMemberLogin, UserError, verifyCaller } from '../_auth/accounts.ts';

const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGINS')?.split(',')[0]?.trim() || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } });

interface Target {
  member_id: string;
  name: string;
  email: string | null;
  user_id: string | null;
  role: string;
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

  /** Runs as the caller: checks they moderate the member's group. */
  const target = async (memberId: string) => {
    const t = await caller.rpc('moderator_login_target', { target_member: memberId });
    if (t.error) throw new UserError(t.error.message);
    return t.data as Target;
  };

  try {
    switch (body.action) {
      case 'add_member': {
        if (typeof body.groupId !== 'string' || typeof body.name !== 'string')
          return json(400, { ok: false, error: 'bad_request' });
        const added = await caller.rpc('moderator_add_member', {
          target_group: body.groupId,
          member_name: body.name,
          member_email: typeof body.email === 'string' ? body.email : null,
          member_role: typeof body.role === 'string' ? body.role : 'member',
          share: typeof body.share === 'number' ? body.share : 1,
        });
        if (added.error) return json(422, { ok: false, error: 'invalid', message: added.error.message });
        const { id } = added.data as { id: string };
        // The member exists now; if their sign-in fails, the moderator can create it later.
        try {
          const login = await setupMemberLogin(db, await target(id));
          const mail = login.emailed ? await flushOutbox(db, 5) : null;
          return json(200, { ok: true, id, login, mail });
        } catch (e) {
          console.error('add_member login failed', e);
          return json(200, {
            ok: true,
            id,
            login: null,
            loginError:
              e instanceof UserError
                ? e.message
                : 'The member was added, but their sign-in could not be created.',
          });
        }
      }

      case 'setup_login': {
        if (typeof body.memberId !== 'string') return json(400, { ok: false, error: 'bad_request' });
        const t = await target(body.memberId);
        if (t.user_id) throw new UserError('This member already has a sign-in. Reset it instead.');
        const login = await setupMemberLogin(db, t);
        const mail = login.emailed ? await flushOutbox(db, 5) : null;
        return json(200, { ok: true, login, mail });
      }

      case 'reset_login': {
        if (typeof body.memberId !== 'string' || typeof body.secret !== 'string')
          return json(400, { ok: false, error: 'bad_request' });
        const t = await target(body.memberId);
        if (!t.user_id) throw new UserError('This member has no sign-in yet. Create one instead.');
        const me = await caller.auth.getUser();
        if (me.error || !me.data.user) return json(401, { ok: false, error: 'unauthorized' });
        const check = await verifyCaller(db, { url, anonKey }, me.data.user, body.secret);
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
        const login = await resetMemberLogin(db, t.member_id, { id: me.data.user.id, role: 'moderator' });
        const mail = login.emailed ? await flushOutbox(db, 5) : null;
        return json(200, { ok: true, login, mail });
      }

      default:
        return json(400, { ok: false, error: 'unknown_action' });
    }
  } catch (e) {
    if (e instanceof UserError) return json(422, { ok: false, error: 'invalid', message: e.message });
    console.error('group-actions failed', e);
    return json(500, {
      ok: false,
      error: 'failed',
      message: 'Something went wrong on the server. Try again.',
    });
  }
});
