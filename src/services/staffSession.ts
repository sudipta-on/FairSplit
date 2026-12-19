/**
 * Lightweight view of the staff session for pages that shouldn't download supabase-js (the landing
 * page), plus the shared inactivity clock.
 *
 * supabase-js keeps the session under `sb-<project-ref>-auth-token`, in localStorage or
 * sessionStorage depending on "Remember me" (see authStorage). Reading that key
 * only tells the UI whether to offer "Go to dashboard"; the server still checks the token on every call.
 *
 * Inactivity: the time of the last interaction is stored in localStorage too, so every open tab
 * shares one clock and a tab reopened after a long gap signs out straight away.
 */
export const IDLE_LIMIT_MS = 5 * 60_000;
export const WARNING_MS = 60_000;

const ACTIVITY_KEY = 'fairsplit-staff-activity';
const CHANGE_EVENT = 'fairsplit-session-change';
const REMEMBER_KEY = 'fairsplit-remember-device';

/**
 * "Remember me" (the session half; rememberedLogin keeps the username). Off (the default): the session lives in sessionStorage, so it
 * ends when the browser closes, and the 5-minute inactivity sign-out applies. On: the session lives
 * in localStorage and survives restarts, and inactivity doesn't sign you out (except in the admin
 * console, which always does).
 */
export function rememberDevice(): boolean {
  try {
    return localStorage.getItem(REMEMBER_KEY) === '1';
  } catch {
    return false;
  }
}

export function setRememberDevice(remember: boolean): void {
  try {
    if (remember) localStorage.setItem(REMEMBER_KEY, '1');
    else localStorage.removeItem(REMEMBER_KEY);
  } catch {
    // Storage unavailable: sessions then last only for this tab anyway.
  }
}

function safe<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

/**
 * Storage for supabase-js: reads from either place, writes where the "remember" choice says, and
 * clears both, so switching the choice never leaves a stale session behind.
 */
export const authStorage = {
  getItem: (key: string): string | null =>
    safe(() => localStorage.getItem(key), null) ?? safe(() => sessionStorage.getItem(key), null),
  setItem: (key: string, value: string): void => {
    const [keep, drop] = rememberDevice() ? [localStorage, sessionStorage] : [sessionStorage, localStorage];
    safe(() => {
      drop.removeItem(key);
      keep.setItem(key, value);
    }, undefined);
  },
  removeItem: (key: string): void => {
    safe(() => {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    }, undefined);
  },
};

function authStorageKey(): string | null {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!url) return null;
  try {
    const ref = new URL(url).hostname.split('.')[0];
    return ref ? `sb-${ref}-auth-token` : null;
  } catch {
    return null;
  }
}

export interface StoredSession {
  email: string;
}

/** The signed-in staff account on this device, or null. */
export function readStoredSession(): StoredSession | null {
  const key = authStorageKey();
  if (!key || typeof localStorage === 'undefined') return null;
  try {
    const raw = authStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { refresh_token?: unknown; user?: { email?: unknown } };
    if (typeof parsed.refresh_token !== 'string') return null;
    return { email: typeof parsed.user?.email === 'string' ? parsed.user.email : '' };
  } catch {
    return null;
  }
}

/** Snapshot for useSyncExternalStore: a string so equal sessions compare equal. */
export function storedSessionEmail(): string | null {
  return readStoredSession()?.email ?? null;
}

export function subscribeSession(callback: () => void): () => void {
  window.addEventListener('storage', callback);
  window.addEventListener(CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(CHANGE_EVENT, callback);
  };
}

/** Call after signing in or out in this tab (localStorage writes don't fire `storage` in the same tab). */
export function notifySessionChange(): void {
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function markActivity(now = Date.now()): void {
  try {
    localStorage.setItem(ACTIVITY_KEY, String(now));
  } catch {
    // Private mode or storage full: the timer then runs per tab only.
  }
}

export function lastActivity(): number | null {
  const value = Number(localStorage.getItem(ACTIVITY_KEY));
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function clearActivity(): void {
  localStorage.removeItem(ACTIVITY_KEY);
  setRememberDevice(false);
}

export type IdleState =
  { phase: 'active' } | { phase: 'warning'; secondsLeft: number } | { phase: 'expired' };

/** Pure: where a session stands, given when the user was last active. */
export function idleState(last: number, now: number): IdleState {
  const idle = now - last;
  if (idle >= IDLE_LIMIT_MS + WARNING_MS) return { phase: 'expired' };
  if (idle >= IDLE_LIMIT_MS)
    return { phase: 'warning', secondsLeft: Math.ceil((IDLE_LIMIT_MS + WARNING_MS - idle) / 1000) };
  return { phase: 'active' };
}
