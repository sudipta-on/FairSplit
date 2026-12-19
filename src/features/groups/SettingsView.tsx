import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, HandCoins, Hash, QrCode, ReceiptText, ShieldCheck, Users } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card } from '@/components/ui/Card';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import { StaffPage, StaffPageHeader } from '@/features/staff/StaffShell';
import { SettingRow, StatusBadge } from '@/features/account/SignInCards';
import { UPI_ID } from '@/features/bills/upi';
import {
  currentMonth,
  groupKeys,
  payeeNameFor,
  setCollectorSettings,
  setDefaultPayer,
  type Dashboard,
} from './api';
import { GroupPicker } from './GroupPicker';
import { RenameGroupButton } from './RenameGroup';
import { SheetBackupCard } from './SheetBackup';
import { useDashboard, useGroupScope } from './scope';

export function SettingsView() {
  const { group } = useGroupScope();
  const dashboard = useDashboard(group.id, currentMonth());

  return (
    <StaffPage>
      <StaffPageHeader
        title="Group settings"
        description="How this group collects money, fills in new expenses and keeps a backup."
        actions={<GroupPicker />}
      />
      {dashboard.isPending ? (
        <div className="flex flex-col gap-5">
          <Skeleton className="rounded-card h-32" />
          <Skeleton className="rounded-card h-72" />
        </div>
      ) : dashboard.isError ? (
        <Card padding="lg">
          <p className="font-medium">Couldn&apos;t load the settings.</p>
          <Button className="mt-4" variant="secondary" onClick={() => void dashboard.refetch()}>
            Try again
          </Button>
        </Card>
      ) : (
        <div className="flex flex-col gap-10">
          <GroupSummary data={dashboard.data} />
          <Section
            id="collecting"
            title="Collecting payments"
            description="Who members pay, and what their bill's QR code pays to."
          >
            <CollectorCard
              key={`${dashboard.data.group.collectorId ?? 'none'}|${dashboard.data.group.collectorUpi ?? ''}`}
              data={dashboard.data}
            />
          </Section>
          <Section id="expenses" title="New expenses" description="What the expense form starts with.">
            <PayerCard key={dashboard.data.group.defaultPayerId ?? 'none'} data={dashboard.data} />
          </Section>
          <Section
            id="backup"
            title="Backup to Google Sheets"
            description="A copy of the group's records in a sheet you own, updated twice a week."
          >
            <SheetBackupCard />
          </Section>
          <Section
            id="about"
            title="About this group"
            description="Details the FairSplit team manages for you."
          >
            <AboutCard data={dashboard.data} />
          </Section>
        </div>
      )}
    </StaffPage>
  );
}

function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="font-display text-title font-semibold">
        {title}
      </h2>
      <p className="text-small text-ink-muted mt-0.5 mb-4">{description}</p>
      {children}
    </section>
  );
}

function copyCode(code: string) {
  void navigator.clipboard.writeText(code).then(
    () => {
      toast('Group code copied', 'success');
    },
    () => {
      toast("Couldn't copy", 'error', 'Select the code and copy it yourself.');
    },
  );
}

/** The group at a glance: its name (with rename), code, size and how it settles. */
function GroupSummary({ data }: { data: Dashboard }) {
  const { group } = useGroupScope();
  const collector = data.members.find((m) => m.id === data.group.collectorId);
  const facts = [
    { label: 'Members', value: String(group.memberCount) },
    { label: 'Settling', value: collector ? 'Collector' : 'Direct' },
    {
      label: 'Status',
      value: group.status === 'active' ? 'Active' : group.status === 'suspended' ? 'Read-only' : 'Archived',
    },
  ];
  const initials = group.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <Card padding="lg">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <span
          aria-hidden="true"
          className="bg-accent-soft text-accent font-display grid size-16 shrink-0 place-items-center rounded-2xl text-[1.4rem] font-semibold"
        >
          {initials}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <p className="font-display text-title truncate font-semibold">{group.name}</p>
            <RenameGroupButton />
          </div>
          <div className="text-small text-ink-muted mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <button
              type="button"
              className="hover:text-ink inline-flex items-center gap-1.5 transition-colors"
              onClick={() => {
                copyCode(group.code);
              }}
            >
              <span className="tabular">{group.code}</span>
              <Copy className="size-3.5" aria-hidden="true" />
              <span className="sr-only">Copy group code</span>
            </button>
            {collector && <span>Collector: {collector.name}</span>}
          </div>
        </div>
        <dl className="border-line grid shrink-0 grid-cols-3 gap-x-6 gap-y-1 border-t pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6">
          {facts.map((f) => (
            <div key={f.label}>
              <dt className="text-caption text-ink-muted">{f.label}</dt>
              <dd className="text-small font-medium">{f.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Card>
  );
}

function CollectorCard({ data }: { data: Dashboard }) {
  const { group } = useGroupScope();
  const queryClient = useQueryClient();
  const saved = { collector: data.group.collectorId ?? '', upi: data.group.collectorUpi ?? '' };
  const [collector, setCollector] = useState(saved.collector);
  const [upi, setUpi] = useState(saved.upi);
  const [submitted, setSubmitted] = useState(false);
  const active = data.members.filter((m) => m.status !== 'inactive');
  const readOnly = group.status !== 'active';
  const changed = collector !== saved.collector || upi.trim() !== saved.upi;
  const upiError =
    submitted && upi.trim() !== '' && !UPI_ID.test(upi.trim())
      ? 'Enter a UPI ID like name@okaxis.'
      : submitted && upi.trim() !== '' && collector === ''
        ? 'Choose who collects before adding a UPI ID.'
        : undefined;

  const save = useMutation({
    mutationFn: () => setCollectorSettings(group.id, collector === '' ? null : collector, upi),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: groupKeys.all });
      toast('Collector settings saved', 'success');
    },
    onError: (error) => {
      toast("Collector settings weren't saved", 'error', error.message);
    },
  });

  return (
    <Card padding="none" className="divide-line divide-y">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setSubmitted(true);
          const trimmed = upi.trim();
          if (trimmed !== '' && (!UPI_ID.test(trimmed) || collector === '')) return;
          save.mutate();
        }}
      >
        <SettingRow
          icon={<HandCoins />}
          title="Collector"
          status={<StatusBadge on={saved.collector !== ''} onLabel="On" offLabel="Off" />}
          description="With a collector, everyone settles with one person, and that person pays back anyone the group owes. Without one, people pay each other."
          open
        >
          <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
            <Select
              label="Who collects"
              value={collector}
              disabled={readOnly}
              options={[
                { value: '', label: 'No collector: people pay each other' },
                ...active.map((m) => ({
                  value: m.id,
                  label: m.id === data.me.memberId ? `${m.name} (you)` : m.name,
                })),
              ]}
              onChange={(event) => {
                setCollector(event.target.value);
              }}
            />
            <Input
              label="Collector's UPI ID"
              placeholder="name@okaxis"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={265}
              disabled={readOnly || collector === ''}
              value={upi}
              error={upiError}
              onChange={(event) => {
                setUpi(event.target.value);
              }}
            />
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={!changed || readOnly} loading={save.isPending}>
              Save collector
            </Button>
            {changed && !save.isPending && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setCollector(saved.collector);
                  setUpi(saved.upi);
                  setSubmitted(false);
                }}
              >
                Undo changes
              </Button>
            )}
          </div>
        </SettingRow>
      </form>
      <SettingRow
        icon={<QrCode />}
        title="Name shown when paying"
        status={<Badge tone="neutral">Automatic</Badge>}
        description={
          <>
            UPI apps show <span className="text-ink font-medium">{payeeNameFor(group.name)}</span> on each
            bill&apos;s QR code. It follows the group name, so rename the group to change it.
          </>
        }
      />
      <SettingRow
        icon={<ShieldCheck />}
        title="Recording payments"
        description="Scanning a QR code only opens the payer's UPI app. A bill counts as paid once a moderator records the money with Settle bills."
      />
    </Card>
  );
}

function PayerCard({ data }: { data: Dashboard }) {
  const { group } = useGroupScope();
  const queryClient = useQueryClient();
  const saved = data.group.defaultPayerId === data.me.memberId ? '' : (data.group.defaultPayerId ?? '');
  const [payer, setPayer] = useState(saved);
  const active = data.members.filter((m) => m.status !== 'inactive');
  const changed = payer !== saved;
  const savedName = saved === '' ? 'you' : (active.find((m) => m.id === saved)?.name ?? 'a former member');

  const save = useMutation({
    mutationFn: () => setDefaultPayer(group.id, payer === '' ? null : payer),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: groupKeys.all });
      toast('Default payer saved', 'success');
    },
    onError: (error) => {
      toast("Default payer wasn't saved", 'error', error.message);
    },
  });

  return (
    <Card padding="none">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <SettingRow
          icon={<ReceiptText />}
          title="Default payer"
          status={<Badge tone="neutral">{savedName === 'you' ? 'You' : savedName}</Badge>}
          description="Filled in as “Paid by” on every new expense. You can still change it on each one."
          open
        >
          <div className="flex max-w-2xl flex-col gap-4 sm:flex-row sm:items-end">
            <Select
              className="sm:flex-1"
              label="Paid by, unless changed"
              value={payer}
              disabled={group.status !== 'active'}
              options={[
                { value: '', label: 'Me, the moderator' },
                ...active
                  .filter((m) => m.id !== data.me.memberId)
                  .map((m) => ({ value: m.id, label: m.name })),
              ]}
              onChange={(event) => {
                setPayer(event.target.value);
              }}
            />
            <Button
              type="submit"
              className="self-start sm:self-auto"
              disabled={!changed}
              loading={save.isPending}
            >
              Save default payer
            </Button>
          </div>
        </SettingRow>
      </form>
    </Card>
  );
}

function AboutCard({ data }: { data: Dashboard }) {
  const { group } = useGroupScope();
  const moderators = data.members.filter((m) => m.role === 'moderator' && m.status !== 'inactive');
  const rows: { icon: ReactNode; label: string; value: ReactNode }[] = [
    {
      icon: <Hash />,
      label: 'Group code',
      value: (
        <span className="flex items-center gap-2">
          <span className="tabular font-medium whitespace-nowrap">{group.code}</span>
          <Button
            size="sm"
            variant="ghost"
            leadingIcon={<Copy className="size-3.5" />}
            onClick={() => {
              copyCode(group.code);
            }}
          >
            Copy
          </Button>
        </span>
      ),
    },
    {
      icon: <Users />,
      label: 'Moderators',
      value: <span className="font-medium">{moderators.map((m) => m.name).join(', ') || 'None'}</span>,
    },
    {
      icon: <ShieldCheck />,
      label: 'Status',
      value: (
        <Badge tone={group.status === 'active' ? 'receive' : 'pending'}>
          {group.status === 'active' ? 'Active' : group.status === 'suspended' ? 'Read-only' : 'Archived'}
        </Badge>
      ),
    },
  ];
  return (
    <Card padding="none">
      <dl className="divide-line divide-y">
        {rows.map((r) => (
          <div key={r.label} className="flex min-h-14 items-center gap-3.5 px-5 py-3 md:px-6">
            <span
              className={cn(
                'bg-surface-sunken text-ink-muted grid size-9 shrink-0 place-items-center rounded-full [&_svg]:size-4',
              )}
              aria-hidden="true"
            >
              {r.icon}
            </span>
            <dt className="text-small text-ink-muted w-24 shrink-0 sm:w-28">{r.label}</dt>
            <dd className="text-small min-w-0 flex-1">{r.value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-caption text-ink-muted border-line border-t px-5 py-4 md:px-6">
        To archive or delete the group, contact the FairSplit team.
      </p>
    </Card>
  );
}
