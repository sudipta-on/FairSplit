import { useState, type ReactNode } from 'react';
import { Eye, HandCoins, History, PieChart, QrCode, UsersRound, Wallet } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Select } from '@/components/ui/Select';
import { cn } from '@/lib/cn';
import { formatPaise, paiseParts } from '@/lib/money';
import {
  balanceStatus,
  ledgerRow,
  monthLabel,
  noActivity,
  type Dashboard,
  type Expense,
  type Member,
} from './api';
import { SpendingChart } from './charts';
import { MemberExpenses } from './MemberExpenses';
import { ReimbursementSheet } from './ReimbursementSheet';

/**
 * A member's dashboard: what they owe, how it adds up, their bill with the UPI code, and the
 * month's expenses with their share. Moderators see exactly this in "Member view", for any member,
 * with the member's own actions turned off.
 */
export function MemberHome({
  data,
  memberId,
  preview,
  onBill,
  onOpen,
}: {
  data: Dashboard;
  memberId: string;
  /** Set when a moderator previews someone's dashboard: switch member, and actions are off. */
  preview?: { onChange: (memberId: string) => void } | undefined;
  onBill: (member: Member) => void;
  onOpen: (expense: Expense) => void;
}) {
  const [asking, setAsking] = useState(false);
  const member = data.members.find((m) => m.id === memberId);
  if (!member) return null;
  const row = ledgerRow(member.id, data.activity.get(member.id) ?? noActivity);
  const status = balanceStatus(row);
  const parts = paiseParts(status.amount, { trimZeroPaise: status.kind === 'settled' });
  const carried = row.previousDue > 0n ? -row.previousDue : row.previousCredit;
  const activeCount = data.members.filter((m) => m.status !== 'inactive').length;
  const collectorName =
    data.group.collectorId === member.id
      ? 'you'
      : (data.members.find((m) => m.id === data.group.collectorId)?.name ?? 'the collector');
  const canAsk = !preview && data.group.status === 'active';

  return (
    <div className="flex flex-col gap-5">
      {preview && (
        <div className="bg-surface-sunken rounded-card flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-start gap-3">
            <Eye className="text-ink-muted mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <div className="text-small">
              <p className="font-medium">You&apos;re seeing {member.name}&apos;s dashboard</p>
              <p className="text-ink-muted">
                This is exactly what they see. Their own buttons are turned off here.
              </p>
            </div>
          </div>
          <Select
            label="Member"
            className="sm:w-56"
            value={member.id}
            onChange={(event) => {
              preview.onChange(event.target.value);
            }}
            options={data.members
              .filter((m) => m.status !== 'inactive')
              .map((m) => ({ value: m.id, label: m.id === data.me.memberId ? `${m.name} (you)` : m.name }))}
          />
        </div>
      )}

      <Card padding="none" className="overflow-hidden">
        <div className="grid lg:grid-cols-[1.15fr_1fr]">
          {/* The headline: where this member stands, and what to do about it. */}
          <div className="relative flex flex-col gap-5 overflow-hidden p-5 md:p-7">
            <div
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute -top-24 -right-20 size-64 rounded-full opacity-[0.12] blur-2xl',
                status.kind === 'due' ? 'bg-owe' : status.kind === 'refund' ? 'bg-receive' : 'bg-accent',
              )}
            />
            <div className="flex items-center gap-3">
              <Avatar name={member.name} avatarId={member.avatarId} size="lg" />
              <div className="min-w-0">
                <p className="font-display text-title truncate font-semibold">Hi, {member.name}</p>
                <p className="text-small text-ink-muted">
                  {monthLabel(data.month)}
                  {data.closedAt !== null ? ', closed' : ''}
                </p>
              </div>
            </div>
            <div>
              <span
                className={cn(
                  'text-caption inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold',
                  status.kind === 'due'
                    ? 'bg-owe/12 text-owe'
                    : status.kind === 'refund'
                      ? 'bg-receive/12 text-receive'
                      : 'bg-accent-soft text-accent',
                )}
              >
                <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                {status.kind === 'due'
                  ? 'To pay'
                  : status.kind === 'refund'
                    ? 'The group owes you'
                    : 'All settled'}
              </span>
              <p
                className={cn(
                  'font-display mt-2 flex items-start font-semibold tracking-[-0.035em]',
                  status.kind === 'due' ? 'text-owe' : status.kind === 'refund' ? 'text-receive' : 'text-ink',
                )}
                aria-label={formatPaise(status.amount)}
              >
                <span className="mt-[0.3em] mr-0.5 text-[1.25rem] leading-none font-medium">
                  {parts.symbol}
                </span>
                <span className="text-figure">{parts.rupees}</span>
                <span className="mt-[0.3em] ml-0.5 text-[1.25rem] leading-none font-medium">
                  {parts.paise}
                </span>
              </p>
              <p className="text-small text-ink-muted mt-1">
                {status.kind === 'due'
                  ? data.group.collectorId !== null
                    ? `Pay ${collectorName} with the QR code on your bill.`
                    : 'Open your bill to see who to pay.'
                  : status.kind === 'refund'
                    ? 'The moderator records it when you are paid back.'
                    : 'Nothing to pay or get back right now.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                leadingIcon={<QrCode className="size-4" />}
                onClick={() => {
                  onBill(member);
                }}
              >
                {status.kind === 'due' ? 'View bill and pay' : 'View bill'}
              </Button>
              {canAsk && (
                <Button
                  variant="secondary"
                  leadingIcon={<HandCoins className="size-4" />}
                  onClick={() => {
                    setAsking(true);
                  }}
                >
                  Ask to be paid back
                </Button>
              )}
            </div>
          </div>

          {/* How the figure adds up, line by line, in "what you owe" terms. */}
          <div className="border-line bg-surface-sunken/45 border-t p-5 md:p-7 lg:border-t-0 lg:border-l">
            <h2 className="text-small font-semibold">How it adds up</h2>
            <dl className="text-small mt-3 flex flex-col">
              <Line
                label="From earlier months"
                note={carried < 0n ? 'owed' : carried > 0n ? 'credit' : undefined}
                paise={-carried}
              />
              <Line label="Your share this month" paise={row.share} />
              <Line label="You paid for the group" paise={-row.paid} />
              <Line
                label={row.credits < 0n ? 'Paid back to you' : 'Payments you made'}
                paise={-row.credits}
              />
              <div className="border-ink/80 mt-1 flex items-baseline justify-between gap-3 border-t-2 pt-2.5">
                <dt className="font-semibold">
                  {status.kind === 'refund' ? 'To get back' : status.kind === 'due' ? 'To pay' : 'Balance'}
                </dt>
                <dd
                  className={cn(
                    'tabular font-display text-[1.05rem] font-semibold',
                    status.kind === 'due' ? 'text-owe' : status.kind === 'refund' ? 'text-receive' : '',
                  )}
                >
                  {formatPaise(status.amount)}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </Card>

      {/* The four numbers a member checks: what came in from before, this month, where they stand
          now, and how many share the bills. */}
      <section aria-label="Summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          icon={<History />}
          label="Previous month due"
          value={
            carried < 0n ? formatPaise(-carried) : carried > 0n ? `−${formatPaise(carried)}` : formatPaise(0n)
          }
          tone={carried < 0n ? 'owe' : carried > 0n ? 'receive' : 'plain'}
          note={
            carried < 0n
              ? 'Still to pay from before'
              : carried > 0n
                ? 'Refund carried in'
                : 'Nothing carried over'
          }
        />
        <Stat icon={<PieChart />} label="Current month share" value={formatPaise(row.share)} tone="accent" />
        <Stat
          icon={status.kind === 'refund' ? <HandCoins /> : <Wallet />}
          label={status.kind === 'refund' ? 'Refund' : 'Due'}
          value={formatPaise(status.amount)}
          tone={status.kind === 'due' ? 'owe' : status.kind === 'refund' ? 'receive' : 'plain'}
          note={status.kind === 'due' ? 'To pay' : status.kind === 'refund' ? 'To get back' : 'All settled'}
        />
        <Stat icon={<UsersRound />} label="People in group" value={String(activeCount)} tone="plain" />
      </section>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1.35fr_1fr] [&>*]:min-w-0">
        <MemberExpenses data={data} memberId={member.id} onOpen={onOpen} />
        <SpendingChart data={data} viewerId={member.id} />
      </div>

      {canAsk && <ReimbursementSheet open={asking} onOpenChange={setAsking} groupId={data.group.id} />}
    </div>
  );
}

/** One line of the sum, signed as it moves what they owe: + adds to it, − takes it off. */
function Line({ label, paise, note }: { label: string; paise: bigint; note?: string | undefined }) {
  const sign = paise > 0n ? '+' : paise < 0n ? '−' : '';
  return (
    <div className="border-line/70 flex items-baseline justify-between gap-3 border-b border-dashed py-2 last:border-b-0">
      <dt className="text-ink-muted">
        {label}
        {note !== undefined && <span className="text-ink-subtle"> ({note})</span>}
      </dt>
      <dd className={cn('tabular font-medium', paise === 0n && 'text-ink-subtle')}>
        {sign !== '' && <span className="text-ink-muted mr-1">{sign}</span>}
        {formatPaise(paise < 0n ? -paise : paise)}
      </dd>
    </div>
  );
}

const statTone = {
  owe: { text: 'text-owe', chip: 'bg-owe/12 text-owe', bar: 'bg-owe' },
  receive: { text: 'text-receive', chip: 'bg-receive/12 text-receive', bar: 'bg-receive' },
  accent: { text: 'text-ink', chip: 'bg-accent-soft text-accent', bar: 'bg-accent' },
  plain: { text: 'text-ink', chip: 'bg-surface-sunken text-ink-muted', bar: 'bg-line-strong' },
} as const;

function Stat({
  icon,
  label,
  value,
  note,
  tone,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  note?: string;
  tone: keyof typeof statTone;
}) {
  const t = statTone[tone];
  return (
    <Card padding="none" className="relative overflow-hidden p-4">
      <span className={cn('absolute inset-x-0 top-0 h-1', t.bar)} aria-hidden="true" />
      <div className="flex items-center gap-2.5">
        <span
          className={cn('grid size-8 shrink-0 place-items-center rounded-lg [&_svg]:size-4', t.chip)}
          aria-hidden="true"
        >
          {icon}
        </span>
        <p className="text-small text-ink-muted leading-tight">{label}</p>
      </div>
      <p className={cn('font-display tabular mt-3 text-[1.35rem] leading-tight font-semibold', t.text)}>
        {value}
      </p>
      {note !== undefined && <p className="text-caption text-ink-muted mt-0.5 truncate">{note}</p>}
    </Card>
  );
}
