import { clearActivity, markActivity, notifySessionChange, setRememberDevice } from './staffSession';

/**
 * Sign-in for every account (members, moderators and the administrator). People sign in with their
 * email address or a username they chose in Account settings. Staff can also use a short staff ID,
 * the local part of an address on a reserved, non-routable domain.
 */
export const STAFF_ID_DOMAIN = 'staff.fairsplit.internal';

export function staffLoginEmail(identifier: string): string {
  const value = identifier.trim().toLowerCase();
  return value.includes('@') ? value : `${value}@${STAFF_ID_DOMAIN}`;
}

/** Members added without an email get a hidden address here; it's never shown to anyone. */
export const MEMBER_EMAIL_DOMAIN = 'member.fairsplit.internal';

export function staffIdOf(email: string | undefined): string {
  if (!email) return '';
  if (email.endsWith(`@${MEMBER_EMAIL_DOMAIN}`)) return 'your account';
  return email.endsWith(`@${STAFF_ID_DOMAIN}`) ? email.slice(0, -STAFF_ID_DOMAIN.length - 1) : email;
}

export type SignInOutcome = { ok: true } | { ok: false; message: string };

const WRONG = "That username, email or password isn't right.";
const TOO_MANY = 'Too many attempts. Wait a few minutes and try again.';
const OFFLINE = "Couldn't sign in right now. Check your connection and try again.";

/**
 * Emails go straight to Supabase Auth. Usernames and staff IDs go to the sign-in Edge Function,
 * which finds the account's email on the server (so it's never revealed) and returns a session.
 */
export async function signInStaff(
  identifier: string,
  password: string,
  remember = false,
): Promise<SignInOutcome> {
  // Decides where the new session is stored, so it must be set before signing in.
  setRememberDevice(remember);
  const { requireSupabase } = await import('./supabase');
  const client = requireSupabase();
  const value = identifier.trim().toLowerCase();

  if (value.includes('@')) {
    const { error } = await client.auth.signInWithPassword({ email: value, password });
    if (error) {
      if (error.code === 'invalid_credentials') return { ok: false, message: WRONG };
      return { ok: false, message: error.status === 429 ? TOO_MANY : OFFLINE };
    }
  } else {
    const result: {
      data: { ok?: boolean; session?: { access_token: string; refresh_token: string } } | null;
      error: (Error & { context?: Response }) | null;
    } = await client.functions.invoke('sign-in', { body: { username: value, password } });
    if (result.error || !result.data?.session) {
      const status = result.error?.context?.status;
      if (status === 401) return { ok: false, message: WRONG };
      return { ok: false, message: status === 429 ? TOO_MANY : OFFLINE };
    }
    const { error } = await client.auth.setSession(result.data.session);
    if (error) return { ok: false, message: OFFLINE };
  }
  markActivity();
  notifySessionChange();
  return { ok: true };
}

const WRONG_PIN = "That username or MPIN isn't right.";

/**
 * Members sign in with a username and a 6-digit MPIN. The sign-in Edge Function checks the MPIN in
 * the database (which locks the account after repeated wrong tries) and returns a session.
 */
export async function signInWithPin(username: string, pin: string, remember = false): Promise<SignInOutcome> {
  setRememberDevice(remember);
  const { requireSupabase } = await import('./supabase');
  const client = requireSupabase();
  const result: {
    data: { ok?: boolean; session?: { access_token: string; refresh_token: string } } | null;
    error: (Error & { context?: Response }) | null;
  } = await client.functions.invoke('sign-in', { body: { username: username.trim().toLowerCase(), pin } });
  if (result.error || !result.data?.session) {
    const status = result.error?.context?.status;
    if (status === 401) return { ok: false, message: WRONG_PIN };
    if (status === 429)
      return {
        ok: false,
        message:
          'Too many wrong tries, so sign-in is paused for a while. Try later or ask your moderator to reset your MPIN.',
      };
    return { ok: false, message: OFFLINE };
  }
  const { error } = await client.auth.setSession(result.data.session);
  if (error) return { ok: false, message: OFFLINE };
  markActivity();
  notifySessionChange();
  return { ok: true };
}

export interface StaffStatus {
  isSuperadmin: boolean;
  mustChangePassword: boolean;
  /** Signed in with a temporary MPIN that must be replaced first. */
  mustChangePin: boolean;
  /** Groups this account moderates. */
  moderatorGroups: number;
  /** Groups this account belongs to as an ordinary member. */
  memberGroups: number;
}

export async function fetchStaffStatus(): Promise<StaffStatus> {
  const { requireSupabase } = await import('./supabase');
  const { data, error } = await requireSupabase().rpc('my_staff_status').single<{
    is_superadmin: boolean;
    must_change_password: boolean;
    must_change_pin: boolean | null;
    moderator_groups: number | null;
    member_groups: number | null;
  }>();
  if (error) throw error;
  return {
    isSuperadmin: data.is_superadmin,
    mustChangePassword: data.must_change_password,
    mustChangePin: data.must_change_pin === true,
    moderatorGroups: data.moderator_groups ?? 0,
    memberGroups: data.member_groups ?? 0,
  };
}

export type Home = '/admin' | '/moderator' | '/me';

/** Where an account lands after signing in. The server re-checks the role on every call. */
export function homeFor(status: StaffStatus): Home {
  if (status.isSuperadmin) return '/admin';
  if (status.moderatorGroups > 0 || status.memberGroups === 0) return '/moderator';
  return '/me';
}

/** Signs out of this device. */
export async function signOutStaff(): Promise<void> {
  const { requireSupabase } = await import('./supabase');
  await requireSupabase().auth.signOut({ scope: 'local' });
  clearActivity();
  notifySessionChange();
}

/** Signs out and opens the sign-in, so someone else can sign in. */
export const SWITCH_ACCOUNT_PATH = '/?signin=staff';
export const MEMBER_SIGNIN_PATH = '/?signin=member';

/**
 * Checks the current password before it is changed, so an unattended signed-in device can't be
 * used to take over the account. A successful check just refreshes this session.
 */
export async function verifyPassword(email: string, password: string): Promise<SignInOutcome> {
  const { requireSupabase } = await import('./supabase');
  const { error } = await requireSupabase().auth.signInWithPassword({ email, password });
  if (!error) return { ok: true };
  if (error.code === 'invalid_credentials')
    return { ok: false, message: 'Your current password isn’t right.' };
  if (error.status === 429)
    return { ok: false, message: 'Too many attempts. Wait a few minutes and try again.' };
  return { ok: false, message: "Couldn't check your password. Try again." };
}

export const MIN_PASSWORD_LENGTH = 12;

/** The same rules the checklist shows: length, mixed case, a number and a symbol, and a match. */
export function passwordProblem(password: string, confirm: string): string | undefined {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${String(MIN_PASSWORD_LENGTH)} characters.`;
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password)) return 'Use both upper and lower case letters.';
  if (!/\d/.test(password)) return 'Add at least one number.';
  if (!/[^A-Za-z0-9]/.test(password)) return 'Add at least one symbol.';
  if (password !== confirm) return "The two passwords don't match.";
  return undefined;
}

export async function changePassword(password: string): Promise<SignInOutcome> {
  const { requireSupabase } = await import('./supabase');
  const client = requireSupabase();
  const { error } = await client.auth.updateUser({ password });
  if (error) {
    if (error.code === 'same_password')
      return { ok: false, message: 'Choose a password you haven’t used here before.' };
    if (error.code === 'weak_password')
      return { ok: false, message: 'That password is too weak. Make it longer or less common.' };
    return { ok: false, message: "Couldn't change the password. Try again." };
  }
  const confirmed = await client.rpc('complete_password_change');
  if (confirmed.error || (confirmed.data as unknown) !== true)
    return { ok: false, message: "The password didn't change. Try again." };
  return { ok: true };
}
