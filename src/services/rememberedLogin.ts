/**
 * "Remember me" on this browser: the sign-in form fills in the username (and whether it was an MPIN or
 * a password sign-in) next time. Only the username is kept, in localStorage, and never a password or
 * MPIN. Signing in with "Remember me" off, or choosing "Not you?", forgets it.
 *
 * Staying signed in is the other half of "Remember me"; see rememberDevice in staffSession.
 */
const KEY = 'fairsplit-remembered-login';

export type LoginKind = 'member' | 'moderator';

export interface RememberedLogin {
  kind: LoginKind;
  username: string;
  method: 'pin' | 'password';
}

function isRemembered(value: unknown): value is RememberedLogin {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    (v.kind === 'member' || v.kind === 'moderator') &&
    typeof v.username === 'string' &&
    v.username.length > 0 &&
    v.username.length <= 254 &&
    (v.method === 'pin' || v.method === 'password')
  );
}

/** The remembered sign-in for this kind of account, if any. */
export function rememberedLogin(kind: LoginKind): RememberedLogin | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return isRemembered(parsed) && parsed.kind === kind ? parsed : null;
  } catch {
    return null;
  }
}

export function rememberLogin(login: RememberedLogin): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...login, username: login.username.trim() }));
  } catch {
    // Private browsing: nothing is remembered.
  }
}

export function forgetLogin(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to forget.
  }
}
