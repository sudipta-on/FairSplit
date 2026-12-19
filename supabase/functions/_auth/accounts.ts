/**
 * Sign-in accounts for group members, shared by the Edge Functions.
 *
 * Members sign in with a username and a 6-digit MPIN. The MPIN's bcrypt hash lives in the database
 * (private.pins) and is checked there, with lockouts; the account's Supabase Auth password is random
 * and never known to anyone. Members added without an email get a private placeholder address on a
 * reserved domain, so every account still has a unique email inside Supabase Auth.
 *
 * Temporary MPINs are generated here and either returned once (for the moderator to share) or set by
 * the mail worker at send time. They are never stored in plain text.
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { createClient } from 'npm:@supabase/supabase-js@2';

export const MEMBER_EMAIL_DOMAIN = 'member.fairsplit.internal';

function randomHex(bytes: number) {
  return [...crypto.getRandomValues(new Uint8Array(bytes))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const randomUnusablePassword = () => randomHex(32);

/** Same rules as private.pin_problem(): no repeated digits, patterns or runs. */
export function pinIsGuessable(pin: string) {
  if (!/^\d{6}$/.test(pin)) return true;
  if (/^(.)\1{5}$/.test(pin) || /^(..)\1\1$/.test(pin) || /^(...)\1$/.test(pin)) return true;
  const d = [...pin].map(Number);
  const steps = d.slice(1).map((v, i) => (v - d[i]! + 10) % 10);
  return steps.every((s) => s === 1) || steps.every((s) => s === 9);
}

/** A uniformly random 6-digit MPIN that isn't an easy pattern. */
export function randomPin(): string {
  for (;;) {
    // Rejection sampling keeps every value equally likely.
    const n = crypto.getRandomValues(new Uint32Array(1))[0]!;
    if (n >= 4_294_000_000) continue;
    const pin = String(n % 1_000_000).padStart(6, '0');
    if (!pinIsGuessable(pin)) return pin;
  }
}

/** Finds the account for `email` or creates one (with a random, unusable password). */
export async function ensureAccount(db: SupabaseClient, email: string | null, name: string) {
  if (email) {
    const existing = await db.rpc('service_user_id_by_email', { address: email });
    if (existing.error) throw new Error('lookup_failed');
    if (typeof existing.data === 'string') return { userId: existing.data, created: false };
  }
  const created = await db.auth.admin.createUser({
    email: email ?? `m-${randomHex(12)}@${MEMBER_EMAIL_DOMAIN}`,
    password: randomUnusablePassword(),
    email_confirm: true,
    user_metadata: { display_name: name },
  });
  if (created.error || !created.data.user) throw new Error('account_create_failed');
  return { userId: created.data.user.id, created: true };
}

export interface LoginResult {
  username: string;
  /** Present only when the caller must hand it over (no email on file). Shown once, never stored. */
  pin: string | null;
  emailed: boolean;
  method: 'pin' | 'password';
}

/** Gives a member (already checked by the caller's RPC) a sign-in: account, username, temporary MPIN. */
export async function setupMemberLogin(
  db: SupabaseClient,
  member: { member_id: string; name: string; email: string | null },
): Promise<LoginResult> {
  const account = await ensureAccount(db, member.email, member.name);
  const setup = await db.rpc('service_setup_member_login', {
    target_member: member.member_id,
    member_user: account.userId,
    new_account: account.created,
  });
  if (setup.error) throw new UserError(setup.error.message);
  const data = setup.data as { username: string; needs_pin: boolean; emailed: boolean };
  let pin: string | null = null;
  if (data.needs_pin) {
    pin = randomPin();
    const set = await db.rpc('service_set_temp_pin', { target_user: account.userId, pin });
    if (set.error) throw new Error('pin_set_failed');
  }
  return { username: data.username, pin, emailed: data.emailed, method: 'pin' };
}

/** Resets a member's sign-in (caller already re-verified and authorised). */
export async function resetMemberLogin(
  db: SupabaseClient,
  memberId: string,
  actor: { id: string; role: 'moderator' | 'superadmin' },
): Promise<LoginResult> {
  const reset = await db.rpc('service_reset_member_login', {
    target_member: memberId,
    actor: actor.id,
    actor_role: actor.role,
  });
  if (reset.error) throw new UserError(reset.error.message);
  const data = reset.data as {
    method: 'pin' | 'password';
    username: string;
    user_id: string;
    emailed: boolean;
    needs_pin: boolean;
  };
  let pin: string | null = null;
  if (data.method === 'pin') {
    // Their old MPIN and any old password stop working now, even before the email arrives.
    const replaced = randomPin();
    const set = await db.rpc('service_set_temp_pin', { target_user: data.user_id, pin: replaced });
    if (set.error) throw new Error('pin_set_failed');
    const scrambled = await db.auth.admin.updateUserById(data.user_id, {
      password: randomUnusablePassword(),
    });
    if (scrambled.error) throw new Error('password_scramble_failed');
    if (data.needs_pin) pin = replaced;
  }
  return { username: data.username, pin, emailed: data.emailed, method: data.method };
}

/** An error whose message is safe to show the caller (it comes from our own database checks). */
export class UserError extends Error {}

/**
 * Step two of a sensitive action: checks the caller's own password (or MPIN) on the server. Wrong
 * attempts are throttled per account. Returns 'ok', 'wrong' or 'locked'.
 */
export async function verifyCaller(
  db: SupabaseClient,
  env: { url: string; anonKey: string },
  caller: { id: string; email?: string | undefined },
  secret: string,
): Promise<'ok' | 'wrong' | 'locked'> {
  if (!secret || secret.length > 200) return 'wrong';
  const identifier = `reauth:${caller.id}`;
  const allowed = await db.rpc('service_login_allowed', { identifier });
  if (allowed.error) throw new Error('throttle_check_failed');
  if (allowed.data !== true) return 'locked';

  // Six digits is an MPIN; anything else is a password (passwords need 12+ characters).
  let ok = false;
  let tryPassword = !/^\d{6}$/.test(secret);
  if (!tryPassword) {
    const pinCheck = await db.rpc('service_check_pin', { target_user: caller.id, pin: secret });
    if (pinCheck.error) throw new Error('pin_check_failed');
    if (pinCheck.data === 'locked') return 'locked';
    if (pinCheck.data === 'ok') ok = true;
    else if (pinCheck.data === 'no_pin') tryPassword = true;
  }
  if (!ok && tryPassword && caller.email) {
    const auth = createClient(env.url, env.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const signed = await auth.auth.signInWithPassword({ email: caller.email, password: secret });
    if (signed.error?.status === 429) return 'locked';
    ok = !signed.error && Boolean(signed.data.session);
    // Only this check's session is ended; the caller stays signed in elsewhere.
    if (ok) await auth.auth.signOut({ scope: 'local' });
  }
  await db.rpc('service_login_result', { identifier, succeeded: ok });
  return ok ? 'ok' : 'wrong';
}
