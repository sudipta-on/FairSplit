/**
 * Superadmin actions that need the service role (docs/ARCHITECTURE.md §9.1):
 *
 *   create_group   { groupName, moderatorName, moderatorEmail, mode?, fromRequest? }
 *                  Creates the group through admin_create_group (which checks the caller is a
 *                  superadmin), creates or finds the moderator's sign-in account, and emails the invite.
 *   resend_invite  { groupId }   Sends the moderator a fresh invite (and a new temporary password if
 *                  they haven't chosen their own yet).
 *   send_mail      {}            Sends anything waiting in the outbox.
 *   reset_login    { memberId, secret }  Two-step: `secret` is the administrator's own password,
 *                  checked here first. Members get a new temporary MPIN (emailed, or returned once
 *                  when they have no email); moderators with a password get a temporary password by email.
 *   delete_group   { groupId, confirmName, secret }  Two-step: password re-checked here, and the
 *                  typed group name checked by admin_delete_group. The group is hidden, not erased.
 *
 * verify_jwt is on, and every action re-checks the caller with my_staff_status() using their own token.
 */
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { flushOutbox, relayConfigured, relayHealth } from '../_mail/mail.ts';
import { resetMemberLogin, UserError, verifyCaller } from '../_auth/accounts.ts';

const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGINS')?.split(',')[0]?.trim() || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } });

function randomUnusablePassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Finds the moderator's account by email, creating it (with an unusable password) if needed. */
async function ensureAccount(db: SupabaseClient, email: string, name: string) {
  const existing = await db.rpc('service_user_id_by_email', { address: email });
  if (existing.error) throw new Error('lookup_failed');
  if (typeof existing.data === 'string') return { userId: existing.data, created: false };

  const created = await db.auth.admin.createUser({
    email,
    password: randomUnusablePassword(),
    email_confirm: true,
    user_metadata: { display_name: name },
  });
  if (created.error || !created.data.user) throw new Error('account_create_failed');
  return { userId: created.data.user.id, created: true };
}

async function inviteModerator(db: SupabaseClient, groupId: string) {
  const { data: moderator, error } = await db
    .from('group_members')
    .select('display_name, contact_email')
    .eq('group_id', groupId)
    .eq('role', 'moderator')
    .order('created_at')
    .limit(1)
    .single();
  if (error || !moderator?.contact_email) throw new Error('moderator_missing');
  const account = await ensureAccount(db, moderator.contact_email, moderator.display_name);
  const linked = await db.rpc('service_link_moderator', {
    target_group: groupId,
    moderator_user: account.userId,
    new_account: account.created,
  });
  if (linked.error) throw new Error('link_failed');
  return account;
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

  // The caller's own client: database functions see their identity and enforce the role checks.
  const caller = createClient(url, anonKey, {
    auth: { persistSession: false },
    global: { headers: { Authorization: authorization } },
  });
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });

  const status = await caller.rpc('my_staff_status');
  const me = Array.isArray(status.data) ? status.data[0] : null;
  if (status.error || !me?.is_superadmin) return json(403, { ok: false, error: 'forbidden' });
  if (me.must_change_password) return json(403, { ok: false, error: 'change_password_first' });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json(400, { ok: false, error: 'bad_json' });
  }

  try {
    switch (body.action) {
      case 'create_group': {
        const created = await caller.rpc('admin_create_group', {
          group_name: body.groupName,
          moderator_name: body.moderatorName,
          moderator_email: body.moderatorEmail,
          mode: body.mode === 'collector' ? 'collector' : 'peer_to_peer',
          from_request: typeof body.fromRequest === 'string' ? body.fromRequest : null,
        });
        if (created.error) return json(422, { ok: false, error: 'invalid', message: created.error.message });
        const group = created.data as { id: string; code: string };
        let inviteError: string | null = null;
        try {
          await inviteModerator(db, group.id);
        } catch (e) {
          inviteError = e instanceof Error ? e.message : 'invite_failed';
        }
        const mail = await flushOutbox(db);
        return json(200, { ok: true, ...group, inviteError, mail });
      }

      case 'resend_invite': {
        if (typeof body.groupId !== 'string') return json(400, { ok: false, error: 'bad_request' });
        await inviteModerator(db, body.groupId);
        const mail = await flushOutbox(db);
        return json(200, { ok: true, mail });
      }

      case 'send_mail': {
        const mail = await flushOutbox(db, 25);
        return json(200, { ok: true, mail });
      }

      case 'reset_login':
      case 'delete_group': {
        if (typeof body.secret !== 'string') return json(400, { ok: false, error: 'bad_request' });
        const me = await caller.auth.getUser();
        if (me.error || !me.data.user) return json(401, { ok: false, error: 'unauthorized' });

        if (body.action === 'reset_login') {
          if (typeof body.memberId !== 'string') return json(400, { ok: false, error: 'bad_request' });
          const target = await caller.rpc('admin_login_target', { target_member: body.memberId });
          if (target.error) return json(422, { ok: false, error: 'invalid', message: target.error.message });
        } else if (typeof body.groupId !== 'string' || typeof body.confirmName !== 'string') {
          return json(400, { ok: false, error: 'bad_request' });
        }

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
            message: "That isn't your current password.",
          });

        if (body.action === 'reset_login') {
          try {
            const login = await resetMemberLogin(db, body.memberId as string, {
              id: me.data.user.id,
              role: 'superadmin',
            });
            const mail = login.emailed ? await flushOutbox(db, 5) : null;
            return json(200, { ok: true, login, mail });
          } catch (e) {
            if (e instanceof UserError) return json(422, { ok: false, error: 'invalid', message: e.message });
            throw e;
          }
        }
        const deleted = await caller.rpc('admin_delete_group', {
          target: body.groupId,
          typed_name: body.confirmName,
        });
        if (deleted.error) return json(422, { ok: false, error: 'invalid', message: deleted.error.message });
        return json(200, { ok: true });
      }

      case 'mail_config':
        return json(200, {
          ok: true,
          configured: relayConfigured(),
          relay: relayConfigured() ? await relayHealth() : null,
        });

      default:
        return json(400, { ok: false, error: 'unknown_action' });
    }
  } catch (e) {
    console.error('admin-actions failed', e);
    return json(500, { ok: false, error: e instanceof Error ? e.message : 'failed' });
  }
});
