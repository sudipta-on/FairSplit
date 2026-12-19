import type { BadgeTone } from '@/components/ui/Badge';
import type { GroupStatus, MemberStatus, RequestStatus } from './api';

export const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
export const dateOnly = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });
export const shortDay = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
export const count = new Intl.NumberFormat('en-IN');

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** "5 minutes ago", "yesterday", or a date for anything older than a week. */
export function timeAgo(iso: string, now = Date.now()): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return 'just now';
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return relative.format(Math.round(seconds / 3600), 'hour');
  if (abs < 7 * 86400) return relative.format(Math.round(seconds / 86400), 'day');
  return dateOnly.format(new Date(iso));
}

export const requestTone: Record<RequestStatus, BadgeTone> = {
  pending: 'pending',
  needs_info: 'accent',
  approved: 'receive',
  rejected: 'owe',
  fulfilled: 'receive',
};
export const requestLabel: Record<RequestStatus, string> = {
  pending: 'New',
  needs_info: 'Waiting on requester',
  approved: 'Approved',
  rejected: 'Declined',
  fulfilled: 'Group created',
};

export const groupTone: Record<GroupStatus, BadgeTone> = {
  active: 'receive',
  suspended: 'pending',
  archived: 'neutral',
};
export const groupLabel: Record<GroupStatus, string> = {
  active: 'Active',
  suspended: 'Suspended',
  archived: 'Archived',
};

export const memberTone: Record<MemberStatus, BadgeTone> = {
  invited: 'pending',
  active: 'receive',
  inactive: 'neutral',
};
export const memberLabel: Record<MemberStatus, string> = {
  invited: 'Invited',
  active: 'Signed in',
  inactive: 'Inactive',
};

export const modeLabel = { peer_to_peer: 'Pay each other', collector: 'One collector' } as const;

const actionLabels: Record<string, string> = {
  group_created: 'Group created',
  group_request_reviewed: 'Request reviewed',
  group_status_changed: 'Group status changed',
  group_note_updated: 'Admin note updated',
  moderator_invited: 'Moderator invited',
  password_changed: 'Password changed',
};

export function describeActivity(action: string, after: Record<string, unknown> | null): string {
  const label = actionLabels[action] ?? action.replace(/_/g, ' ');
  const name = typeof after?.name === 'string' ? after.name : null;
  const status = typeof after?.status === 'string' ? after.status : null;
  if (action === 'group_created' && name) return `${label}: ${name}`;
  if (action === 'group_request_reviewed' && status)
    return `${label}: ${(requestLabel as Record<string, string | undefined>)[status] ?? status}`;
  if (action === 'group_status_changed' && status) return `${label} to ${status}`;
  return label;
}

export const templateLabel: Record<string, string> = {
  group_request: 'New request (to you)',
  request_update: 'Request update',
  request_approved: 'Request approved',
  moderator_invite: 'Moderator invite',
};
