import { requireSupabase } from '@/services/supabase';

/** Where the group's Google Sheet backup stands (public.group_sheet_status). */
export interface SheetStatus {
  linked: boolean;
  sheet_id: string | null;
  linked_at: string | null;
  last_backup_at: string | null;
  last_backup_ok: boolean | null;
  last_backup_message: string | null;
  last_backup_kind: 'manual' | 'scheduled' | null;
  last_restore_at: string | null;
  last_restore_by: string | null;
  last_restore_summary: RestoreSummary | null;
  last_auto_run_at: string | null;
}

/** Whether the server can reach Google Sheets, and the account sheets must be shared with. */
export interface SheetRelay {
  ready: boolean;
  email: string | null;
  error?: string;
}

export interface RestoreSummary {
  expenses: number;
  payments: number;
  members_added: number;
  expenses_added: number;
  expenses_changed: number;
  expenses_removed: number;
  payments_added: number;
  payments_changed: number;
  payments_voided: number;
  months_closed: number;
  months_opened: number;
}

interface SheetResult {
  ok: boolean;
  message?: string;
  status?: SheetStatus;
  relay?: SheetRelay;
  summary?: RestoreSummary;
  backedUp?: boolean;
}

export const sheetKeys = { status: (groupId: string) => ['sheet-backup', groupId] as const };

/** Calls the sheet-sync Edge Function and turns a failure into an Error with the server's message. */
async function sheetCall(body: Record<string, unknown>): Promise<SheetResult> {
  const result: { data: SheetResult | null; error: Error | null } =
    await requireSupabase().functions.invoke<SheetResult>('sheet-sync', { body });
  if (result.error) {
    const context = (result.error as { context?: Response }).context;
    const details = context ? ((await context.json().catch(() => null)) as SheetResult | null) : null;
    throw new Error(details?.message ?? "Couldn't reach the server. Try again.");
  }
  if (!result.data?.ok) throw new Error(result.data?.message ?? 'That didn’t work. Try again.');
  return result.data;
}

export async function getSheetStatus(groupId: string) {
  const r = await sheetCall({ action: 'status', groupId });
  return {
    status: r.status as SheetStatus,
    relay: r.relay ?? { ready: false, email: null },
  };
}

export const linkSheet = (groupId: string, sheet: string) => sheetCall({ action: 'link', groupId, sheet });
export const unlinkSheet = (groupId: string) => sheetCall({ action: 'unlink', groupId });
export const backupToSheet = (groupId: string) => sheetCall({ action: 'backup', groupId });
export const restoreFromSheet = (groupId: string, confirmCode: string) =>
  sheetCall({ action: 'restore', groupId, confirmCode });

export const sheetUrl = (sheetId: string) => `https://docs.google.com/spreadsheets/d/${sheetId}/edit`;

/** The same check the server makes, so the form can say so before sending. */
export function looksLikeSheet(input: string): boolean {
  const text = input.trim();
  return /\/spreadsheets\/d\/[A-Za-z0-9_-]{25,100}/.test(text) || /^[A-Za-z0-9_-]{25,100}$/.test(text);
}

/** India has no daylight saving, so IST is always UTC+5:30. */
const IST_OFFSET_MS = 330 * 60 * 1000;
/** The Apps Script triggers: Sunday (0) and Wednesday (3), at 3 am India time. */
const AUTO_DAYS = [0, 3];
const AUTO_HOUR_IST = 3;

/** When the next automatic backup should run (Sunday or Wednesday, about 3 am India time). */
export function nextAutoBackup(now: Date = new Date()): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  for (let add = 0; add <= 7; add++) {
    const day = new Date(
      Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + add, AUTO_HOUR_IST),
    );
    const at = new Date(day.getTime() - IST_OFFSET_MS);
    if (AUTO_DAYS.includes(day.getUTCDay()) && at.getTime() > now.getTime()) return at;
  }
  return now;
}

/** "1 added, 2 changed" for one kind of row, or "no changes". */
export function describeRestore(s: RestoreSummary): string[] {
  const part = (items: [number, string][]) => {
    const said = items.filter(([n]) => n > 0).map(([n, word]) => `${String(n)} ${word}`);
    return said.length ? said.join(', ') : 'no changes';
  };
  return [
    `Expenses: ${part([
      [s.expenses_added, 'added'],
      [s.expenses_changed, 'changed'],
      [s.expenses_removed, 'removed'],
    ])}`,
    `Payments: ${part([
      [s.payments_added, 'added'],
      [s.payments_changed, 'changed'],
      [s.payments_voided, 'voided'],
    ])}`,
    ...(s.members_added ? [`Members: ${String(s.members_added)} added`] : []),
    ...(s.months_closed || s.months_opened
      ? [
          `Closed months: ${part([
            [s.months_closed, 'closed'],
            [s.months_opened, 'reopened'],
          ])}`,
        ]
      : []),
  ];
}
