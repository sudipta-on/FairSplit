import { useState, type SyntheticEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  CircleAlert,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  History,
  RotateCcw,
  UploadCloud,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import { SettingRow } from '@/features/account/SignInCards';
import { dateTime, timeAgo } from '@/features/admin/format';
import { useGroupScope } from './scope';
import {
  backupToSheet,
  describeRestore,
  getSheetStatus,
  linkSheet,
  looksLikeSheet,
  nextAutoBackup,
  restoreFromSheet,
  sheetKeys,
  sheetUrl,
  unlinkSheet,
  type SheetRelay,
  type SheetStatus,
} from './sheetApi';

const weekday = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

/**
 * Backup to Google Sheets: link a sheet, back up now, restore, and the twice-weekly automatic backup.
 * Everything is checked again on the server (moderator only, sheet must be this group's backup).
 */
export function SheetBackupCard() {
  const { group } = useGroupScope();
  const status = useQuery({
    queryKey: sheetKeys.status(group.id),
    queryFn: () => getSheetStatus(group.id),
    staleTime: 60_000,
  });

  if (status.isPending) return <Skeleton className="rounded-card h-48" />;
  if (status.isError)
    return (
      <Card padding="lg">
        <p className="font-medium">Couldn&apos;t load the backup settings.</p>
        <p className="text-small text-ink-muted mt-1">{status.error.message}</p>
        <Button className="mt-4" variant="secondary" onClick={() => void status.refetch()}>
          Try again
        </Button>
      </Card>
    );

  const { status: s, relay } = status.data;
  return s.linked && s.sheet_id ? (
    <LinkedCard status={s} sheetId={s.sheet_id} relay={relay} />
  ) : (
    <LinkForm relay={relay} />
  );
}

function useRefresh() {
  const { group } = useGroupScope();
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: sheetKeys.status(group.id) });
}

function copy(text: string, what: string) {
  void navigator.clipboard.writeText(text).then(
    () => {
      toast(`${what} copied`, 'success');
    },
    () => {
      toast("Couldn't copy", 'error', 'Select the text and copy it yourself.');
    },
  );
}

function NotReady({ relay }: { relay: SheetRelay }) {
  const outdated = relay.error === 'relay_outdated';
  return (
    <div className="border-pending/30 bg-pending-soft rounded-control text-small flex gap-2.5 border p-3.5">
      <CircleAlert className="text-pending mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p>
        <span className="font-medium">Sheet backups aren&apos;t switched on yet.</span>{' '}
        {outdated
          ? 'The administrator needs to deploy the updated FairSplit Apps Script (version 4).'
          : 'The server can’t reach Google Sheets right now. Ask the administrator, or try again later.'}
      </p>
    </div>
  );
}

/** Not linked yet: three steps, then paste the link. */
function LinkForm({ relay, onDone }: { relay: SheetRelay; onDone?: () => void }) {
  const { group } = useGroupScope();
  const refresh = useRefresh();
  const [sheet, setSheet] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const readOnly = group.status !== 'active';
  const error =
    submitted && !looksLikeSheet(sheet)
      ? 'Paste the link from your browser’s address bar (docs.google.com/spreadsheets/d/…).'
      : undefined;

  const link = useMutation({
    mutationFn: () => linkSheet(group.id, sheet.trim()),
    onSuccess: async (r) => {
      await refresh();
      toast(
        r.backedUp ? 'Sheet linked and backed up' : 'Sheet linked',
        r.backedUp ? 'success' : 'info',
        r.message,
      );
      onDone?.();
    },
    onError: (e) => {
      toast("The sheet wasn't linked", 'error', e.message);
    },
  });

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (!looksLikeSheet(sheet)) return;
    link.mutate();
  };

  const steps = [
    <>
      Create a new, empty Google Sheet (
      <a
        className="text-accent font-medium underline-offset-2 hover:underline"
        href="https://sheets.new"
        target="_blank"
        rel="noreferrer"
      >
        sheets.new
      </a>
      ). Use one sheet per group.
    </>,
    relay.email ? (
      <>
        Click <span className="text-ink font-medium">Share</span> and add{' '}
        <button
          type="button"
          className="text-ink bg-surface-sunken rounded-control inline-flex items-center gap-1 px-1.5 py-0.5 font-medium break-all"
          onClick={() => {
            copy(relay.email ?? '', 'Email address');
          }}
        >
          {relay.email}
          <Copy className="size-3 shrink-0" aria-hidden="true" />
          <span className="sr-only">Copy</span>
        </button>{' '}
        as <span className="text-ink font-medium">Editor</span>.
      </>
    ) : (
      <>Share it with the FairSplit Google account as Editor.</>
    ),
    <>Copy the sheet&apos;s link from the address bar and paste it below.</>,
  ];

  return (
    <Card padding="none" className="divide-line divide-y">
      <SettingRow
        icon={<FileSpreadsheet />}
        title="Google Sheet"
        status={<Badge tone="neutral">Not linked</Badge>}
        description="Keep a copy of this group's expenses, payments and closed months in a Google Sheet you own. It's updated every Sunday and Wednesday, and you can restore the group from it."
        open
      >
        <div className="flex max-w-2xl flex-col gap-5">
          {!relay.ready && <NotReady relay={relay} />}
          <ol className="text-small text-ink-muted flex flex-col gap-2.5">
            {steps.map((step, i) => (
              <li key={i} className="flex gap-3">
                <span className="bg-accent-soft text-accent text-caption grid size-6 shrink-0 place-items-center rounded-full font-semibold">
                  {i + 1}
                </span>
                <span className="pt-0.5">{step}</span>
              </li>
            ))}
          </ol>
          <form noValidate onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <Input
                label="Sheet link"
                placeholder="https://docs.google.com/spreadsheets/d/…"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={sheet}
                error={error}
                disabled={readOnly || !relay.ready}
                onChange={(event) => {
                  setSheet(event.target.value);
                }}
              />
            </div>
            <div className="flex gap-2 sm:pt-7">
              <Button type="submit" loading={link.isPending} disabled={readOnly || !relay.ready}>
                Link and back up
              </Button>
              {onDone && (
                <Button type="button" variant="ghost" onClick={onDone}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
          {readOnly && (
            <p className="text-small text-ink-muted">
              This group is read-only, so a sheet can&apos;t be linked now.
            </p>
          )}
        </div>
      </SettingRow>
    </Card>
  );
}

function LinkedCard({
  status: s,
  sheetId,
  relay,
}: {
  status: SheetStatus;
  sheetId: string;
  relay: SheetRelay;
}) {
  const { group } = useGroupScope();
  const refresh = useRefresh();
  const [changing, setChanging] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const readOnly = group.status !== 'active';

  const backup = useMutation({
    mutationFn: () => backupToSheet(group.id),
    onSuccess: async (r) => {
      await refresh();
      toast('Backed up', 'success', r.message);
    },
    onError: async (e) => {
      await refresh();
      toast("The backup didn't finish", 'error', e.message);
    },
  });

  const unlink = useMutation({
    mutationFn: () => unlinkSheet(group.id),
    onSuccess: async (r) => {
      await refresh();
      toast('Sheet unlinked', 'success', r.message);
    },
    onError: (e) => {
      toast("The sheet wasn't unlinked", 'error', e.message);
    },
  });

  if (changing)
    return (
      <LinkForm
        relay={relay}
        onDone={() => {
          setChanging(false);
        }}
      />
    );

  const failed = s.last_backup_ok === false;
  const next = nextAutoBackup();

  return (
    <>
      <Card padding="none" className="divide-line divide-y">
        <SettingRow
          icon={<FileSpreadsheet />}
          title="Google Sheet"
          status={<Badge tone="receive">Linked</Badge>}
          description={
            s.linked_at
              ? `Linked ${timeAgo(s.linked_at)}. FairSplit writes its own tabs; others are left alone.`
              : ''
          }
          open
        >
          <div className="flex flex-wrap gap-2">
            <a
              className={buttonClasses({ variant: 'secondary', size: 'sm' })}
              href={sheetUrl(sheetId)}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink className="size-4" aria-hidden="true" />
              Open sheet
            </a>
            {!readOnly && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setChanging(true);
                  }}
                >
                  Change sheet
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={unlink.isPending}
                  onClick={() => {
                    unlink.mutate();
                  }}
                >
                  Unlink
                </Button>
              </>
            )}
          </div>
        </SettingRow>

        <SettingRow
          icon={<UploadCloud />}
          title="Last backup"
          status={
            s.last_backup_at ? (
              <Badge tone={failed ? 'owe' : 'receive'}>{failed ? 'Failed' : 'Up to date'}</Badge>
            ) : (
              <Badge tone="neutral">Not yet</Badge>
            )
          }
          description={
            s.last_backup_at
              ? `${dateTime.format(new Date(s.last_backup_at))}, ${
                  s.last_backup_kind === 'scheduled' ? 'automatic' : 'by hand'
                }.${failed && s.last_backup_message ? ` ${s.last_backup_message}` : ''}`
              : 'Nothing has been written to the sheet yet.'
          }
          open
        >
          {!relay.ready && (
            <div className="mb-4 max-w-2xl">
              <NotReady relay={relay} />
            </div>
          )}
          <Button
            size="sm"
            loading={backup.isPending}
            disabled={!relay.ready}
            onClick={() => {
              backup.mutate();
            }}
          >
            Back up now
          </Button>
        </SettingRow>

        <SettingRow
          icon={<CalendarClock />}
          title="Automatic backups"
          status={<Badge tone="accent">Sun &amp; Wed</Badge>}
          description={
            <>
              Every Sunday and Wednesday at about 3 am. Next: {weekday.format(next)}.
              {s.last_auto_run_at && <> Last automatic run {timeAgo(s.last_auto_run_at)}.</>}
            </>
          }
        />

        <SettingRow
          icon={<History />}
          title="Restore from sheet"
          description={
            s.last_restore_at
              ? `Last restored ${dateTime.format(new Date(s.last_restore_at))}${
                  s.last_restore_by ? ` by ${s.last_restore_by}` : ''
                }.`
              : 'Makes this group match the sheet: its expenses, payments and closed months.'
          }
          open
        >
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={<RotateCcw className="size-4" />}
            disabled={readOnly || !s.last_backup_at || !relay.ready}
            onClick={() => {
              setRestoring(true);
            }}
          >
            Restore…
          </Button>
        </SettingRow>
      </Card>
      <RestoreSheet key={restoring ? 'open' : 'closed'} open={restoring} onOpenChange={setRestoring} />
    </>
  );
}

function RestoreSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { group } = useGroupScope();
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const matches = code.trim().toUpperCase() === group.code.toUpperCase();

  const restore = useMutation({
    mutationFn: () => restoreFromSheet(group.id, code.trim()),
    onSuccess: async (r) => {
      // Expenses, payments, bills and the ledger may all have changed.
      await queryClient.invalidateQueries();
      toast(
        'Restored from your sheet',
        'success',
        r.summary ? describeRestore(r.summary).join('. ') + '.' : r.message,
      );
      onOpenChange(false);
    },
    onError: (e) => {
      toast('Nothing was restored', 'error', e.message);
    },
  });

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (!matches) return;
    restore.mutate();
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Restore from Google Sheet"
      description="The group will match what the sheet says now, including any edits made in the sheet."
    >
      <form noValidate onSubmit={submit} className="flex flex-col gap-5">
        <ul className="text-small text-ink-muted flex flex-col gap-2">
          <li>
            Expenses in the sheet are added or updated. Expenses not in the sheet are removed (their history
            is kept).
          </li>
          <li>Payments not in the sheet are voided, never deleted.</li>
          <li>
            Closed months follow the sheet. Roles, sign-ins, the collector and the UPI ID don&apos;t change.
          </li>
          <li>Every row is checked first. If anything is wrong, nothing changes.</li>
          <li>Generate bills again afterwards, so members see the restored amounts.</li>
        </ul>
        <Input
          label={`Type the group code (${group.code}) to confirm`}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          value={code}
          error={submitted && !matches ? 'That isn’t this group’s code.' : undefined}
          onChange={(event) => {
            setCode(event.target.value);
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="danger" loading={restore.isPending}>
            Restore group
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            Cancel
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
