/**
 * Admin console data. Every call is checked again on the server (security-definer functions call
 * private.assert_superadmin; admin-actions re-checks the caller's token), so hiding a screen is
 * never the protection.
 */
import { requireSupabase } from '@/services/supabase';

export type RequestStatus = 'pending' | 'needs_info' | 'approved' | 'rejected' | 'fulfilled';
export type GroupStatus = 'active' | 'suspended' | 'archived';
export type MemberStatus = 'invited' | 'active' | 'inactive';
export type SettlementMode = 'peer_to_peer' | 'collector';

export interface GroupRequestRow {
  id: string;
  full_name: string;
  email: string;
  group_name: string;
  message: string | null;
  status: RequestStatus;
  admin_note: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface Dashboard {
  groups_total: number;
  groups_active: number;
  members_total: number;
  requests_pending: number;
  requests_total: number;
  visitors_today: number;
  visitors_7d: number;
  visitors_30d: number;
  page_views_30d: number;
  daily: { day: string; visitors: number; views: number }[];
  top_pages: { path: string; views: number }[];
  devices: { device: string; visitors: number }[];
  referrers: { host: string; visitors: number }[];
  recent_activity: {
    at: string;
    action: string;
    entity_type: string | null;
    after: Record<string, unknown> | null;
  }[];
}

export interface GroupRow {
  id: string;
  code: string;
  name: string;
  status: GroupStatus;
  settlement_mode: SettlementMode;
  created_at: string;
  member_count: number;
  moderator_name: string | null;
  moderator_email: string | null;
  moderator_status: MemberStatus | null;
}

export interface GroupDetail {
  group: {
    id: string;
    code: string;
    name: string;
    status: GroupStatus;
    settlement_mode: SettlementMode;
    currency: string;
    timezone: string;
    created_at: string;
    updated_at: string;
  };
  members: {
    id: string;
    display_name: string;
    member_code: string;
    role: 'moderator' | 'member';
    status: MemberStatus;
    contact_email: string | null;
    created_at: string;
    has_account: boolean;
    username: string | null;
  }[];
  admin_note: string;
  request: {
    id: string;
    full_name: string;
    email: string;
    message: string | null;
    created_at: string;
  } | null;
  activity: { at: string; action: string; after: Record<string, unknown> | null }[];
}

export interface EmailStatus {
  queued: number;
  failed: number;
  sent_7d: number;
  last_sent_at: string | null;
  recent: {
    id: string;
    template: string;
    to: string;
    status: 'queued' | 'sending' | 'sent' | 'failed' | 'deferred';
    attempts: number;
    last_error: string | null;
    created_at: string;
    sent_at: string | null;
  }[];
}

export interface MailResult {
  configured: boolean;
  sent: number;
  failed: number;
  errors: string[];
}

interface RawResult {
  data: unknown;
  error: { message: string } | null;
}

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const result: RawResult = await requireSupabase().rpc(name, args);
  if (result.error) throw new Error(result.error.message);
  return result.data as T;
}

export const fetchDashboard = () => rpc<Dashboard>('admin_dashboard');
export const fetchGroups = () => rpc<GroupRow[]>('admin_list_groups');
export const fetchGroupDetail = (id: string) => rpc<GroupDetail>('admin_group_detail', { target: id });
export const fetchEmailStatus = () => rpc<EmailStatus>('admin_email_status');

export const setGroupStatus = (id: string, status: GroupStatus) =>
  rpc<null>('admin_set_group_status', { target: id, new_status: status });
export const setGroupNote = (id: string, note: string) =>
  rpc<null>('admin_set_group_note', { target: id, note });
export const reviewRequest = (id: string, status: RequestStatus, note: string | null) =>
  rpc<null>('review_group_request', { request_id: id, new_status: status, note });

export async function fetchRequests(): Promise<GroupRequestRow[]> {
  const result: RawResult = await requireSupabase()
    .from('group_creation_requests')
    .select('id, full_name, email, group_name, message, status, admin_note, created_at, reviewed_at')
    .order('created_at', { ascending: false })
    .limit(200);
  if (result.error) throw new Error(result.error.message);
  return result.data as GroupRequestRow[];
}

/** Calls the admin-actions Edge Function and returns its JSON, or throws with a readable message. */
async function adminAction<T>(body: Record<string, unknown>): Promise<T> {
  const result: { data: T | null; error: unknown } = await requireSupabase().functions.invoke<T>(
    'admin-actions',
    {
      body,
    },
  );
  const { data, error } = result;
  if (error) {
    let message = 'The server could not complete that. Try again.';
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      const parsed = (await context.json().catch(() => null)) as { message?: string; error?: string } | null;
      if (parsed?.message) message = parsed.message;
      else if (parsed?.error === 'change_password_first') message = 'Change your temporary password first.';
      else if (parsed?.error === 'forbidden') message = 'Only administrators can do that.';
    }
    throw new Error(message);
  }
  if (!data) throw new Error('No response from the server.');
  return data;
}

export interface CreateGroupInput {
  groupName: string;
  moderatorName: string;
  moderatorEmail: string;
  mode: SettlementMode;
  fromRequest?: string;
}

export const createGroup = (input: CreateGroupInput) =>
  adminAction<{ id: string; code: string; inviteError: string | null; mail: MailResult }>({
    action: 'create_group',
    ...input,
  });
export const resendInvite = (groupId: string) =>
  adminAction<{ mail: MailResult }>({ action: 'resend_invite', groupId });
export const sendQueuedMail = () => adminAction<{ mail: MailResult }>({ action: 'send_mail' });
export interface RelayHealth {
  reachable: boolean;
  scriptId?: string;
  secretSet?: boolean;
  propertyNames?: string[];
  version?: number;
  problem?: 'old_version' | 'not_json' | 'unreachable';
  secretLength: number;
}
export const fetchMailConfig = () =>
  adminAction<{ configured: boolean; relay: RelayHealth | null }>({ action: 'mail_config' });

/** What's wrong with the relay, in plain words, or null if it looks ready. */
export function relayProblem(relay: RelayHealth | null): string | null {
  if (!relay) return null;
  if (!relay.reachable) return 'The APPS_SCRIPT_URL in Supabase doesn’t answer. Check it ends in /exec.';
  if (relay.problem === 'old_version')
    return 'The web app is running old code. In Apps Script: Deploy → Manage deployments → edit (pencil) → Version: New version → Deploy. The URL stays the same.';
  if (relay.problem === 'not_json')
    return 'The URL answered, but not as the FairSplit relay. Check that APPS_SCRIPT_URL is this script’s web app /exec link and that access is set to “Anyone”.';
  if (relay.secretSet === false) {
    const names = relay.propertyNames?.length ? relay.propertyNames.join(', ') : 'none';
    return `The script can’t see its secret. Script properties it found: ${names}. Add FAIRSPLIT_SECRET in this project (script ID ${relay.scriptId ?? 'unknown'}).`;
  }
  return null;
}

/** Plain-language summary of a mail attempt, for toasts. */
export function describeMail(mail: MailResult): {
  title: string;
  tone: 'success' | 'warning' | 'error';
  detail?: string;
} {
  if (!mail.configured)
    return {
      title: 'Email is queued, not sent',
      tone: 'warning',
      detail: 'Email delivery isn’t set up yet. Open Email to finish setup; queued messages go out then.',
    };
  if (mail.errors.includes('not_configured'))
    return {
      title: 'Apps Script is missing its secret',
      tone: 'warning',
      detail:
        'In the Apps Script project open Project Settings → Script properties and add FAIRSPLIT_SECRET with the same value as APPS_SCRIPT_SECRET in Supabase. Email waits until then; no retries are used up.',
    };
  if (mail.errors.includes('bad_signature'))
    return {
      title: 'The two secrets don’t match',
      tone: 'error',
      detail:
        'FAIRSPLIT_SECRET in Apps Script must equal APPS_SCRIPT_SECRET in Supabase exactly (no spaces or quotes).',
    };
  if (mail.failed > 0)
    return {
      title: 'Some email didn’t send',
      tone: 'error',
      detail: `It will retry automatically. Last error: ${mail.errors[0] ?? 'unknown'}.`,
    };
  return {
    title: mail.sent > 0 ? `Email sent (${String(mail.sent)})` : 'Nothing waiting to send',
    tone: 'success',
  };
}
