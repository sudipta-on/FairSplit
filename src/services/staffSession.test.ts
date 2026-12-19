import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  IDLE_LIMIT_MS,
  WARNING_MS,
  clearActivity,
  idleState,
  lastActivity,
  markActivity,
  authStorage,
  readStoredSession,
  rememberDevice,
  setRememberDevice,
} from './staffSession';

describe('idleState', () => {
  const start = 1_000_000;
  it('is active for the first 5 minutes', () => {
    expect(idleState(start, start)).toEqual({ phase: 'active' });
    expect(idleState(start, start + IDLE_LIMIT_MS - 1)).toEqual({ phase: 'active' });
  });
  it('counts down 60 seconds after 5 idle minutes', () => {
    expect(idleState(start, start + IDLE_LIMIT_MS)).toEqual({ phase: 'warning', secondsLeft: 60 });
    expect(idleState(start, start + IDLE_LIMIT_MS + 30_500)).toEqual({ phase: 'warning', secondsLeft: 30 });
    expect(idleState(start, start + IDLE_LIMIT_MS + WARNING_MS - 1)).toEqual({
      phase: 'warning',
      secondsLeft: 1,
    });
  });
  it('expires after 6 minutes, including after the device slept', () => {
    expect(idleState(start, start + IDLE_LIMIT_MS + WARNING_MS)).toEqual({ phase: 'expired' });
    expect(idleState(start, start + 3_600_000)).toEqual({ phase: 'expired' });
  });
});

describe('activity clock', () => {
  afterEach(() => {
    localStorage.clear();
  });
  it('stores and clears the last activity time', () => {
    expect(lastActivity()).toBeNull();
    markActivity(123_456);
    expect(lastActivity()).toBe(123_456);
    clearActivity();
    expect(lastActivity()).toBeNull();
  });
});

describe('readStoredSession', () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllEnvs();
  });
  it('reads the supabase-js session for this project', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://abcdref.supabase.co');
    expect(readStoredSession()).toBeNull();
    localStorage.setItem(
      'sb-abcdref-auth-token',
      JSON.stringify({ refresh_token: 'r', user: { email: 'admin314@staff.fairsplit.internal' } }),
    );
    expect(readStoredSession()).toEqual({ email: 'admin314@staff.fairsplit.internal' });
  });
  it('ignores malformed or token-less entries', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://abcdref.supabase.co');
    localStorage.setItem('sb-abcdref-auth-token', '{not json');
    expect(readStoredSession()).toBeNull();
    localStorage.setItem('sb-abcdref-auth-token', JSON.stringify({ user: {} }));
    expect(readStoredSession()).toBeNull();
  });
});

describe('keep me signed in', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('keeps the session only for this browser session by default', () => {
    expect(rememberDevice()).toBe(false);
    authStorage.setItem('k', 'v');
    expect(sessionStorage.getItem('k')).toBe('v');
    expect(localStorage.getItem('k')).toBeNull();
    expect(authStorage.getItem('k')).toBe('v');
  });

  it('keeps the session across restarts when chosen, and moves it out of session storage', () => {
    authStorage.setItem('k', 'old');
    setRememberDevice(true);
    authStorage.setItem('k', 'new');
    expect(localStorage.getItem('k')).toBe('new');
    expect(sessionStorage.getItem('k')).toBeNull();
  });

  it('forgets the choice and the session on sign-out', () => {
    setRememberDevice(true);
    authStorage.setItem('k', 'v');
    authStorage.removeItem('k');
    clearActivity();
    expect(authStorage.getItem('k')).toBeNull();
    expect(rememberDevice()).toBe(false);
  });
});
