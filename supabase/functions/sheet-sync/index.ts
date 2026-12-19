/**
 * Google Sheets backup and restore for a group (docs/ARCHITECTURE.md, "Sheet backup").
 *
 * Moderator actions (Authorization: the moderator's session; every permission check runs in the
 * database as the caller):
 *   status   { groupId }                     The link, the last backup/restore, and the Google account
 *                                            the sheet must be shared with.
 *   link     { groupId, sheet }              Checks the relay can open the sheet, saves it, backs up.
 *   unlink   { groupId }
 *   backup   { groupId }                     Writes the group's data into its sheet now.
 *   restore  { groupId, confirmCode }        Reads the sheet and makes the group match it.
 *
 * Scheduled run: the Apps Script trigger (Sunday and Wednesday) posts { payload, ts, sig } signed with
 * APPS_SCRIPT_SECRET and payload { kind: 'scheduled' }. Every linked group is backed up. The call also
 * keeps the Supabase project active.
 *
 * The sheets are read and written by the Apps Script relay, which runs as its owner's Google account,
 * so no Google credentials are stored anywhere. verify_jwt is off because the scheduled call has no
 * session; user actions are checked below.
 */
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { callRelay, relayConfigured, relayHealth, verifyRelaySigned } from '../_mail/relay.ts';
import { buildTabs, parseSheetId, parseTabs, TAB_NAMES, type Backup } from '../_shared/sheetBackup.ts';

/** A permission or validation message from the database, safe to show. */
class UserError extends Error {}

/** The relay version that understands sheets. */
const RELAY_SHEETS_VERSION = 4;
const SCHEDULED_BATCH = 25;

const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGINS')?.split(',')[0]?.trim() || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } });

const fail = (status: number, error: string, message: string) => json(status, { ok: false, error, message });

/** What the relay's errors mean for a moderator. */
function relayMessage(error: unknown, shareWith: string | null): string {
  const share = shareWith
    ? `Share the sheet with ${shareWith} as Editor`
    : 'Share the sheet with the FairSplit Google account as Editor';
  switch (error) {
    case 'no_access':
      return `FairSplit can't open that sheet yet. ${share}, then try again.`;
    case 'not_empty':
      return 'That sheet already has other data. Use a new, empty Google Sheet for the backup.';
    case 'other_group':
      return 'That sheet holds the backup of a different group. Use a new, empty Google Sheet.';
    case 'not_backup':
      return 'That sheet has no FairSplit backup in it yet. Back up first.';
    case 'relay_outdated':
    case 'unknown_kind':
      return 'Sheet backups need the updated FairSplit Apps Script. Ask the administrator to deploy version 4.';
    case 'relay_not_configured':
    case 'not_configured':
      return 'Sheet backups are not set up on the server yet. Ask the administrator.';
    case 'timeout':
      return 'Google Sheets took too long to answer. Try again in a minute.';
    default:
      return "Couldn't reach Google Sheets. Try again in a minute.";
  }
}

/** Version 4 of the relay is needed; the health check (GET) says which one is deployed. */
async function relayReady(): Promise<{ ready: boolean; error?: string }> {
  if (!relayConfigured()) return { ready: false, error: 'relay_not_configured' };
  const health = await relayHealth();
  if (!health.reachable) return { ready: false, error: 'unreachable' };
  if ((health.version ?? 0) < RELAY_SHEETS_VERSION) return { ready: false, error: 'relay_outdated' };
  return { ready: true };
}

async function writeSheet(sheetId: string, backup: Backup) {
  return callRelay(
    { kind: 'sheet_write', sheetId, groupId: backup.group.id, tabs: buildTabs(backup) },
    90_000,
  );
}

async function record(
  db: SupabaseClient,
  groupId: string,
  sheetId: string,
  ok: boolean,
  message: string,
  kind: string,
) {
  await db.rpc('service_record_sheet_backup', { target_group: groupId, sheet: sheetId, ok, message, kind });
}

/** The twice-weekly run: backs up every linked group, the longest-waiting first. */
async function runScheduled(db: SupabaseClient) {
  let ok = 0;
  let failed = 0;
  const targets = await db.rpc('service_sheet_targets', { max_groups: SCHEDULED_BATCH });
  const list = (targets.data ?? []) as { group_id: string; sheet_id: string }[];
  for (const t of list) {
    const exported = await db.rpc('service_group_export', { target_group: t.group_id });
    if (exported.error || !exported.data) {
      failed++;
      await record(db, t.group_id, t.sheet_id, false, 'Could not read the group data.', 'scheduled');
      continue;
    }
    const result = await writeSheet(t.sheet_id, exported.data as Backup);
    if (result.ok === true) ok++;
    else failed++;
    await record(
      db,
      t.group_id,
      t.sheet_id,
      result.ok === true,
      result.ok === true ? 'Backed up automatically.' : relayMessage(result.error, null),
      'scheduled',
    );
  }
  await db.rpc('service_record_sync_run', { total: list.length, succeeded: ok, failed });
  return { total: list.length, succeeded: ok, failed };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return fail(405, 'method_not_allowed', 'Use POST.');

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return fail(500, 'not_configured', 'The server is not set up.');
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return fail(400, 'bad_json', 'The request was not valid.');
  }

  // The scheduled run from the Apps Script trigger: signed, no session.
  if (typeof body.sig === 'string') {
    const signed = await verifyRelaySigned(body);
    if (!signed || signed.kind !== 'scheduled') return fail(401, 'bad_signature', 'Not signed.');
    const work = runScheduled(db);
    const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
    if (runtime) {
      // Answer at once (the trigger's request would time out); the backups finish in the background.
      runtime.waitUntil(work);
      return json(200, { ok: true, started: true });
    }
    return json(200, { ok: true, ...(await work) });
  }

  const authorization = req.headers.get('Authorization');
  if (!authorization) return fail(401, 'unauthorized', 'Sign in first.');
  const caller = createClient(url, anonKey, {
    auth: { persistSession: false },
    global: { headers: { Authorization: authorization } },
  });
  const groupId = typeof body.groupId === 'string' ? body.groupId : '';
  if (!/^[0-9a-f-]{36}$/.test(groupId)) return fail(400, 'bad_request', 'Choose a group.');

  /** Runs as the caller, so only the group's moderator gets past it. */
  const status = async () => {
    const s = await caller.rpc('group_sheet_status', { target_group: groupId });
    if (s.error) throw new UserError(s.error.message);
    return s.data as { linked: boolean; sheet_id: string | null } & Record<string, unknown>;
  };

  const shareWith = async (): Promise<{ email: string | null; ready: boolean; error?: string }> => {
    const ready = await relayReady();
    if (!ready.ready) return { email: null, ...ready };
    const info = await callRelay({ kind: 'sheet_info' }, 30_000);
    return info.ok === true && typeof info.email === 'string'
      ? { email: info.email, ready: true }
      : { email: null, ready: false, error: typeof info.error === 'string' ? info.error : 'unreachable' };
  };

  const backupNow = async (kind: 'manual') => {
    const data = await caller.rpc('group_backup_data', { target_group: groupId });
    if (data.error) throw new UserError(data.error.message);
    const { sheet_id: sheetId, backup } = data.data as { sheet_id: string; backup: Backup };
    const ready = await relayReady();
    const result = ready.ready ? await writeSheet(sheetId, backup) : { ok: false, error: ready.error };
    const ok = result.ok === true;
    const message = ok ? 'Backed up.' : relayMessage(result.error, null);
    await record(db, groupId, sheetId, ok, message, kind);
    return { ok, message, error: ok ? undefined : result.error };
  };

  try {
    switch (body.action) {
      case 'status': {
        const s = await status();
        return json(200, { ok: true, status: s, relay: await shareWith() });
      }

      case 'link': {
        await status();
        const sheetId = parseSheetId(typeof body.sheet === 'string' ? body.sheet : '');
        if (!sheetId)
          return fail(
            422,
            'invalid',
            'Paste the link of a Google Sheet (it looks like docs.google.com/spreadsheets/d/…).',
          );
        const relay = await shareWith();
        if (!relay.ready) return fail(503, relay.error ?? 'relay', relayMessage(relay.error, null));
        const check = await callRelay({ kind: 'sheet_check', sheetId, groupId }, 30_000);
        if (check.ok !== true)
          return fail(422, String(check.error ?? 'relay'), relayMessage(check.error, relay.email));
        const saved = await caller.rpc('set_group_sheet', { target_group: groupId, sheet: sheetId });
        if (saved.error) return fail(422, 'invalid', saved.error.message);
        const first = await backupNow('manual');
        return json(200, {
          ok: true,
          title: typeof check.title === 'string' ? check.title : null,
          backedUp: first.ok,
          message: first.ok ? 'Sheet linked and backed up.' : `Sheet linked. ${first.message}`,
        });
      }

      case 'unlink': {
        const cleared = await caller.rpc('clear_group_sheet', { target_group: groupId });
        if (cleared.error) return fail(422, 'invalid', cleared.error.message);
        return json(200, {
          ok: true,
          message: 'Sheet unlinked. Automatic backups for this group have stopped.',
        });
      }

      case 'backup': {
        const result = await backupNow('manual');
        return result.ok
          ? json(200, { ok: true, message: 'Backed up to your sheet.' })
          : fail(502, String(result.error ?? 'relay'), result.message);
      }

      case 'restore': {
        const s = await status();
        if (!s.linked || !s.sheet_id) return fail(422, 'not_linked', 'Link a Google Sheet first.');
        if (typeof body.confirmCode !== 'string' || body.confirmCode.trim() === '')
          return fail(422, 'invalid', 'Type the group code to confirm the restore.');
        const ready = await relayReady();
        if (!ready.ready) return fail(503, ready.error ?? 'relay', relayMessage(ready.error, null));
        const read = await callRelay(
          { kind: 'sheet_read', sheetId: s.sheet_id, groupId, tabNames: TAB_NAMES },
          90_000,
        );
        if (read.ok !== true || typeof read.tabs !== 'object' || read.tabs === null)
          return fail(422, String(read.error ?? 'relay'), relayMessage(read.error, null));
        const parsed = parseTabs(read.tabs as Record<string, unknown>);
        if (!parsed.ok)
          return json(422, {
            ok: false,
            error: 'sheet_invalid',
            message: `The sheet has problems, so nothing was restored. ${parsed.errors.join(' ')}`,
            problems: parsed.errors,
          });
        const restored = await caller.rpc('restore_group_backup', {
          target_group: groupId,
          backup: parsed.backup,
          confirm_code: body.confirmCode,
        });
        if (restored.error) return fail(422, 'invalid', `Nothing was restored. ${restored.error.message}`);
        return json(200, { ok: true, message: 'Restored from your sheet.', summary: restored.data });
      }

      default:
        return fail(400, 'bad_request', 'Unknown action.');
    }
  } catch (e) {
    if (e instanceof UserError)
      return /jwt|token/i.test(e.message)
        ? fail(401, 'unauthorized', 'Your session has ended. Sign in again.')
        : fail(403, 'forbidden', e.message);
    console.error('sheet-sync', e);
    return fail(500, 'server_error', 'Something went wrong on the server. Try again.');
  }
});
