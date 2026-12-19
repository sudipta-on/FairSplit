/**
 * Mail worker shared by the Edge Functions (docs/ARCHITECTURE.md §9.1).
 *
 * Database functions only queue rows in public.email_outbox. flushOutbox() claims a batch, renders
 * each template, and posts it to the Apps Script relay with an HMAC signature in the body
 * (Apps Script's doPost can't read request headers). Failures back off and retry up to 5 times.
 *
 * The wording and design of each email live in ./templates.ts.
 *
 * Temporary passwords and MPINs are never stored: a fresh one is set at send time and written only
 * into that email.
 *
 * Signing and the relay call itself live in ./relay.ts.
 *
 * Secrets: APPS_SCRIPT_URL, APPS_SCRIPT_SECRET (required to send), APP_URL (optional sign-in link).
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { randomPin } from '../_auth/accounts.ts';
import {
  emailVerifyEmail,
  groupRequestEmail,
  memberInviteEmail,
  moderatorInviteEmail,
  requestApprovedEmail,
  requestUpdateEmail,
  type Rendered,
} from './templates.ts';
import { callRelay, relayConfigured } from './relay.ts';

export { relayConfigured, relayHealth, type RelayHealth } from './relay.ts';

interface OutboxRow {
  id: string;
  to_email: string;
  template: string;
  data: Record<string, unknown>;
  attempts: number;
}

export interface FlushResult {
  configured: boolean;
  sent: number;
  failed: number;
  errors: string[];
}

const str = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);

function appUrl(path = '/') {
  const base = (Deno.env.get('APP_URL') ?? '').replace(/\/+$/, '');
  return base ? `${base}${path}` : null;
}

function randomPassword() {
  // 18 characters from an unambiguous set, with every character class so it passes any policy.
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '!@#$%*?-'];
  const all = sets.join('');
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  const chars = [...bytes].map((b) => all[b % all.length]!);
  sets.forEach((set, i) => (chars[i] = set[bytes[i]! % set.length]!));
  // Shuffle so the guaranteed characters aren't always first.
  const order = crypto.getRandomValues(new Uint32Array(chars.length));
  return chars
    .map((c, i) => [c, order[i]!] as const)
    .sort((a, b) => a[1] - b[1])
    .map(([c]) => c)
    .join('');
}

/**
 * For invites to an account that has never chosen a password: sets a fresh temporary one now and
 * returns it for this email only. Returns null for accounts that already have their own password.
 */
async function temporaryPassword(db: SupabaseClient, d: Record<string, unknown>): Promise<string | null> {
  const userId = str(d.userId);
  if (d.includePassword !== true || !userId) return null;
  const { data: allowed } = await db.rpc('service_may_reset_password', { target_user: userId });
  if (allowed !== true) return null;
  const password = randomPassword();
  const updated = await db.auth.admin.updateUserById(userId, { password });
  if (updated.error) throw new Error('password_set_failed');
  const marked = await db.rpc('service_mark_temporary_password', { target_user: userId });
  if (marked.error) throw new Error('password_mark_failed');
  return password;
}

/**
 * For member invites and resets: sets a fresh temporary MPIN now and returns it for this email only.
 * Returns null when the member already chose their own MPIN.
 */
async function temporaryPin(db: SupabaseClient, d: Record<string, unknown>): Promise<string | null> {
  const userId = str(d.userId);
  if (d.includePin !== true || !userId) return null;
  const { data: allowed } = await db.rpc('service_may_issue_pin', { target_user: userId });
  if (allowed !== true) return null;
  const pin = randomPin();
  const set = await db.rpc('service_set_temp_pin', { target_user: userId, pin });
  if (set.error) throw new Error('pin_set_failed');
  return pin;
}

/** Gathers what each template needs (from the row, the database, or a fresh password) and renders it. */
async function render(db: SupabaseClient, row: OutboxRow): Promise<Rendered> {
  const d = row.data;

  switch (row.template) {
    case 'group_request': {
      const { data: request, error } = await db
        .from('group_creation_requests')
        .select('full_name, email, group_name, message')
        .eq('id', str(d.requestId))
        .single();
      if (error || !request) throw new Error('request_missing');
      return groupRequestEmail({
        reference: str(d.reference),
        fullName: request.full_name,
        email: request.email,
        groupName: request.group_name,
        message: request.message ?? null,
        adminUrl: appUrl('/admin/requests'),
      });
    }

    case 'request_update':
      return requestUpdateEmail({
        status: str(d.status) === 'rejected' ? 'rejected' : 'needs_info',
        fullName: str(d.fullName),
        groupName: str(d.groupName),
        reference: str(d.reference),
        note: str(d.note),
      });

    case 'request_approved':
      return requestApprovedEmail({
        fullName: str(d.fullName),
        groupName: str(d.groupName),
        moderatorName: str(d.moderatorName),
        groupCode: str(d.groupCode),
        reference: str(d.reference),
      });

    case 'moderator_invite': {
      const password = await temporaryPassword(db, d);
      return moderatorInviteEmail({
        moderatorName: str(d.moderatorName),
        groupName: str(d.groupName),
        groupCode: str(d.groupCode),
        email: row.to_email,
        password,
        signInUrl: appUrl('/?signin=staff'),
        reset: d.reset === true,
      });
    }

    case 'member_invite':
      return memberInviteEmail({
        memberName: str(d.memberName),
        moderatorName: str(d.moderatorName, 'Your moderator'),
        groupName: str(d.groupName),
        username: str(d.username),
        pin: await temporaryPin(db, d),
        reset: d.reset === true,
        signInUrl: appUrl('/?signin=member'),
      });

    case 'email_verify': {
      // A fresh code is set now; only its hash is kept.
      const code = randomPin();
      const set = await db.rpc('service_set_email_code', { change_id: str(d.changeId), code });
      if (set.error) throw new Error('code_set_failed');
      return emailVerifyEmail({ name: str(d.name, 'there'), code });
    }

    default:
      throw new Error(`unknown_template:${row.template}`);
  }
}

async function postToRelay(id: string, to: string, mail: Rendered): Promise<{ ok: boolean; error?: string }> {
  const result = await callRelay({ id, to, ...mail });
  return result.ok === true
    ? { ok: true }
    : { ok: false, error: typeof result.error === 'string' ? result.error : 'relay_error' };
}

/** Sends up to `batch` queued emails. Safe to call often; rows are claimed with SKIP LOCKED. */
export async function flushOutbox(db: SupabaseClient, batch = 10): Promise<FlushResult> {
  const result: FlushResult = { configured: relayConfigured(), sent: 0, failed: 0, errors: [] };
  if (!result.configured) return result;

  const { data, error } = await db.rpc('service_claim_emails', { batch });
  if (error) {
    result.errors.push('claim_failed');
    return result;
  }
  for (const row of (data ?? []) as OutboxRow[]) {
    let outcome: { ok: boolean; error?: string };
    try {
      outcome = await postToRelay(row.id, row.to_email, await render(db, row));
    } catch (e) {
      outcome = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    // not_configured: the script's FAIRSPLIT_SECRET isn't set yet, so don't use up retries.
    // request_missing: the request was deleted, so there is nothing left to send.
    const kind = outcome.ok
      ? 'retry'
      : outcome.error === 'not_configured'
        ? 'not_ready'
        : outcome.error === 'request_missing'
          ? 'give_up'
          : 'retry';
    await db.rpc('service_finish_email', {
      email_id: row.id,
      delivered: outcome.ok,
      failure: outcome.error ?? null,
      outcome: kind,
    });
    if (outcome.ok) result.sent += 1;
    else {
      result.failed += 1;
      if (outcome.error) result.errors.push(outcome.error);
    }
  }
  return result;
}
