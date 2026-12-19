import { describe, expect, it, vi } from 'vitest';

vi.mock('@/services/supabase', () => ({
  requireSupabase: vi.fn(),
  supabase: null,
  supabaseConfigured: false,
}));

import { homeFor, passwordProblem } from '@/services/staffAuth';
import { describeMail, relayProblem } from './api';
import { describeActivity, timeAgo } from './format';

describe('homeFor', () => {
  const status = {
    isSuperadmin: false,
    mustChangePassword: false,
    mustChangePin: false,
    moderatorGroups: 0,
    memberGroups: 0,
  };
  it('sends administrators to the console, even if they also moderate', () => {
    expect(homeFor({ ...status, isSuperadmin: true, moderatorGroups: 2 })).toBe('/admin');
  });
  it('sends moderators to the moderator workspace, even if they are also a member elsewhere', () => {
    expect(homeFor({ ...status, moderatorGroups: 1, memberGroups: 1 })).toBe('/moderator');
  });
  it('sends members to their own workspace', () => {
    expect(homeFor({ ...status, memberGroups: 2 })).toBe('/me');
  });
});

describe('passwordProblem', () => {
  it('accepts a strong matching password', () => {
    expect(passwordProblem('Correct-Horse-9', 'Correct-Horse-9')).toBeUndefined();
  });
  it.each([
    ['Short-1a', 'Short-1a', /12 characters/],
    ['alllowercase-123', 'alllowercase-123', /upper and lower/],
    ['NoNumbersHere-x', 'NoNumbersHere-x', /number/],
    ['NoSymbols12345a', 'NoSymbols12345a', /symbol/],
    ['Correct-Horse-9', 'Correct-Horse-8', /match/],
  ])('rejects %s', (password, confirm, message) => {
    expect(passwordProblem(password, confirm)).toMatch(message);
  });
});

describe('describeMail', () => {
  it('says mail is queued when delivery is not set up', () => {
    expect(describeMail({ configured: false, sent: 0, failed: 0, errors: [] })).toMatchObject({
      tone: 'warning',
    });
  });
  it('reports failures with the first error', () => {
    const result = describeMail({ configured: true, sent: 0, failed: 1, errors: ['http_500'] });
    expect(result.tone).toBe('error');
    expect(result.detail).toContain('http_500');
  });
  it('explains a missing Apps Script secret without using up retries', () => {
    const result = describeMail({ configured: true, sent: 0, failed: 1, errors: ['not_configured'] });
    expect(result.title).toBe('Apps Script is missing its secret');
    expect(result.detail).toContain('FAIRSPLIT_SECRET');
  });
  it('flags mismatched secrets', () => {
    expect(describeMail({ configured: true, sent: 0, failed: 1, errors: ['bad_signature'] }).title).toMatch(
      /don’t match/,
    );
  });
  it('counts sent mail', () => {
    expect(describeMail({ configured: true, sent: 2, failed: 0, errors: [] }).title).toBe('Email sent (2)');
  });
});

describe('describeActivity', () => {
  it('names created groups', () => {
    expect(describeActivity('group_created', { name: 'Flat 4B' })).toBe('Group created: Flat 4B');
  });
  it('labels request reviews in plain words', () => {
    expect(describeActivity('group_request_reviewed', { status: 'rejected' })).toBe(
      'Request reviewed: Declined',
    );
  });
  it('falls back to a readable action name', () => {
    expect(describeActivity('something_new', null)).toBe('something new');
  });
});

describe('timeAgo', () => {
  const now = new Date('2026-12-18T12:00:00Z').getTime();
  it.each([
    ['2026-12-18T11:59:40Z', 'just now'],
    ['2026-12-18T11:55:00Z', '5 minutes ago'],
    ['2026-12-18T09:00:00Z', '3 hours ago'],
    ['2026-12-17T12:00:00Z', 'yesterday'],
  ])('%s is %s', (iso, expected) => {
    expect(timeAgo(iso, now)).toBe(expected);
  });
  it('shows a date after a week', () => {
    expect(timeAgo('2026-11-01T12:00:00Z', now)).toMatch(/2026/);
  });
});

describe('relayProblem', () => {
  it('is quiet when there is nothing to check or the relay is ready', () => {
    expect(relayProblem(null)).toBeNull();
    expect(relayProblem({ reachable: true, secretSet: true, scriptId: 'abc', secretLength: 40 })).toBeNull();
  });
  it('asks for a new deployment when the web app runs old code', () => {
    expect(relayProblem({ reachable: true, problem: 'old_version', secretLength: 40 })).toMatch(
      /New version/,
    );
  });
  it('lists the script properties it found when the secret is missing', () => {
    const message = relayProblem({
      reachable: true,
      secretSet: false,
      propertyNames: ['FAIRSPLIT_SECRET '],
      scriptId: 'abc123',
      secretLength: 40,
    });
    expect(message).toContain('FAIRSPLIT_SECRET ');
    expect(message).toContain('abc123');
  });
  it('flags an unreachable URL', () => {
    expect(relayProblem({ reachable: false, problem: 'unreachable', secretLength: 0 })).toMatch(/\/exec/);
  });
});
