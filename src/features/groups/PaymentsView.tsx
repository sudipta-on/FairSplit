import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Ban, HandCoins, ReceiptText, Wallet } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import { formatPaise } from '@/lib/money';
import { StaffPage, StaffPageHeader } from '@/features/staff/StaffShell';
import {
  dayLabel,
  fetchHistory,
  groupKeys,
  ledgerRow,
  monthLabel,
  noActivity,
  paymentMethodLabel,
  voidSettlement,
  type Dashboard,
  type Settlement,
} from './api';
import { GroupPicker } from './GroupPicker';
import { MonthPicker } from './MonthPicker';
import { useDashboard, useGroupScope, useMonthParam } from './scope';
import { SettleSheet } from './SettleSheet';

type Filter = 'all' | 'expenses' | 'credits';

interface Entry {
  key: string;
  date: string;
  sortKey: string;
  kind: 'expense' | 'credit';
  fromId: string;
  toId: string | null;
  title: string;
  detail: string;
  amount: bigint;
  settlement: Settlement | null;
}

function entriesOf(data: Dashboard): Entry[] {
  const list: Entry[] = [];
  for (const e of data.expenses)
    for (const p of e.payers)
      list.push({
        key: `e-${e.id}-${p.memberId}`,
        date: e.date,
        sortKey: `${e.date}|${e.createdAt}`,
        kind: 'expense',
        fromId: p.memberId,
        toId: null,
        title: e.title,
        detail: e.payers.length > 1 ? `Part of ${formatPaise(e.amount)}` : 'Paid for the group',
        amount: p.amount,
        settlement: null,
      });
  for (const s of data.settlements)
    list.push({
      key: `s-${s.id}`,
      date: s.paidOn,
      sortKey: `${s.paidOn}|${s.createdAt}`,
      kind: 'credit',
      fromId: s.fromId,
      toId: s.toId,
      title: 'Payment',
      detail: [paymentMethodLabel[s.method], s.reference, s.note].filter(Boolean).join(', '),
      amount: s.amount,
      settlement: s,
    });
  return list.sort((a, b) => b.sortKey.localeCompare(a.sortKey));
}

/** Every payment in the month: what members paid for the group, and what they paid in to settle. */
export function PaymentsView() {
  const { group, isModerator } = useGroupScope();
  const [month, setMonth] = useMonthParam();
  const dashboard = useDashboard(group.id, month);
  const history = useQuery({ queryKey: groupKeys.history(group.id), queryFn: () => fetchHistory(group.id) });
  const activeMonths = useMemo(() => new Set(history.data?.map((h) => h.month)), [history.data]);
  const [filter, setFilter] = useState<Filter>('all');
  const [settleOpen, setSettleOpen] = useState(false);
  const [voiding, setVoiding] = useState<Settlement | null>(null);
  const data = dashboard.data;
  const canRecord = isModerator && group.status === 'active' && data?.closedAt === null;

  return (
    <StaffPage>
      <StaffPageHeader
        title="Payments"
        description="Expenses members paid for, and payments recorded to settle bills."
        actions={
          <>
            <GroupPicker />
            <MonthPicker month={month} onChange={setMonth} activeMonths={activeMonths} />
            {canRecord && (
              <Button
                leadingIcon={<HandCoins className="size-4" />}
                onClick={() => {
                  setSettleOpen(true);
                }}
              >
                Settle bills
              </Button>
            )}
          </>
        }
      />
      {dashboard.isPending ? (
        <Skeleton className="rounded-card h-96" />
      ) : dashboard.isError || !data ? (
        <Card padding="lg">
          <p className="font-medium">Couldn&apos;t load the payments.</p>
          <Button className="mt-4" variant="secondary" onClick={() => void dashboard.refetch()}>
            Try again
          </Button>
        </Card>
      ) : (
        <PaymentsBody
          data={data}
          filter={filter}
          setFilter={setFilter}
          canVoid={canRecord}
          onVoid={setVoiding}
        />
      )}
      {data && canRecord && <SettleSheet open={settleOpen} onOpenChange={setSettleOpen} dashboard={data} />}
      <VoidSheet
        settlement={voiding}
        names={new Map(data?.members.map((m) => [m.id, m.name]))}
        onClose={() => {
          setVoiding(null);
        }}
      />
    </StaffPage>
  );
}

function PaymentsBody({
  data,
  filter,
  setFilter,
  canVoid,
  onVoid,
}: {
  data: Dashboard;
  filter: Filter;
  setFilter: (f: Filter) => void;
  canVoid: boolean;
  onVoid: (s: Settlement) => void;
}) {
  const members = new Map(data.members.map((m) => [m.id, m]));
  const nameOf = (id: string) =>
    id === data.me.memberId ? 'You' : (members.get(id)?.name ?? 'Former member');
  const entries = entriesOf(data);
  const shown = entries.filter((e) => filter === 'all' || (filter === 'expenses') === (e.kind === 'expense'));
  const spent = data.expenses.reduce((sum, e) => sum + e.amount, 0n);
  const received = data.settlements.filter((s) => s.voidedAt === null).reduce((sum, s) => sum + s.amount, 0n);
  const due = data.members.reduce(
    (sum, m) => sum + ledgerRow(m.id, data.activity.get(m.id) ?? noActivity).due,
    0n,
  );
  const byDay = new Map<string, Entry[]>();
  for (const e of shown) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        {[
          { label: 'Expenses paid', value: spent, tone: '' },
          { label: 'Payments received', value: received, tone: 'text-receive' },
          { label: 'Still due', value: due, tone: due > 0n ? 'text-owe' : '' },
        ].map((s) => (
          <Card key={s.label} padding="none" className="p-3 sm:p-5">
            <p className="text-caption sm:text-small text-ink-muted font-medium">{s.label}</p>
            <p
              className={cn(
                'font-display tabular mt-1 text-[1.05rem] font-semibold sm:text-[1.5rem]',
                s.tone,
              )}
            >
              {formatPaise(s.value)}
            </p>
          </Card>
        ))}
      </div>
      <Card padding="none">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 pb-3 md:px-5">
          <h2 className="font-semibold">{monthLabel(data.month)}</h2>
          <Segmented
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'expenses', label: 'Expenses' },
              { value: 'credits', label: 'Credits' },
            ]}
          />
        </div>
        {shown.length === 0 ? (
          <EmptyState
            icon={<Wallet />}
            title="No payments yet"
            description={
              filter === 'credits'
                ? 'Payments you record with “Settle bills” show here.'
                : 'Expenses and recorded payments for this month show here.'
            }
          />
        ) : (
          <div className="pb-2">
            {[...byDay.entries()].map(([day, list]) => (
              <section key={day} aria-label={dayLabel(day)}>
                <h3 className="text-caption text-ink-muted bg-surface-sunken/60 px-4 py-1.5 font-medium md:px-5">
                  {dayLabel(day)}
                </h3>
                <ul className="divide-line divide-y">
                  {list.map((e) => {
                    const from = members.get(e.fromId);
                    const voided = e.settlement?.voidedAt != null;
                    return (
                      <li
                        key={e.key}
                        className={cn('flex items-center gap-3 px-4 py-3 md:px-5', voided && 'opacity-60')}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            'grid size-10 shrink-0 place-items-center rounded-[12px] [&_svg]:size-[18px]',
                            e.kind === 'expense'
                              ? 'bg-accent-soft text-accent'
                              : 'bg-receive-soft text-receive',
                          )}
                        >
                          {e.kind === 'expense' ? <ReceiptText /> : <HandCoins />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 font-medium">
                            {from && <Avatar name={from.name} avatarId={from.avatarId} size="xs" />}
                            <span className="truncate">{nameOf(e.fromId)}</span>
                            {e.toId !== null && (
                              <>
                                <ArrowRight className="text-ink-muted size-3.5 shrink-0" aria-label="paid" />
                                <span className="truncate">{nameOf(e.toId)}</span>
                              </>
                            )}
                          </span>
                          <span className="text-small text-ink-muted block truncate">
                            {e.kind === 'expense' ? `${e.title}, ${e.detail.toLowerCase()}` : e.detail}
                            {voided && e.settlement?.voidReason
                              ? `. Cancelled: ${e.settlement.voidReason}`
                              : ''}
                          </span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          <span
                            className={cn(
                              'tabular font-semibold',
                              e.kind === 'credit' && !voided && 'text-receive',
                              voided && 'line-through',
                            )}
                          >
                            {formatPaise(e.amount)}
                          </span>
                          {voided ? (
                            <Badge tone="neutral">Cancelled</Badge>
                          ) : e.kind === 'credit' ? (
                            canVoid && e.settlement ? (
                              <button
                                type="button"
                                className="text-caption text-ink-muted hover:text-owe font-medium"
                                onClick={() => {
                                  if (e.settlement) onVoid(e.settlement);
                                }}
                              >
                                Cancel
                              </button>
                            ) : (
                              <span className="text-caption text-ink-muted">credit</span>
                            )
                          ) : (
                            <span className="text-caption text-ink-muted">expense</span>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function VoidSheet({
  settlement,
  names,
  onClose,
}: {
  settlement: Settlement | null;
  names: Map<string, string>;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [shown, setShown] = useState(settlement);
  const [reason, setReason] = useState('');
  if (settlement !== null && settlement !== shown) {
    setShown(settlement);
    setReason('');
  }
  const cancel = useMutation({
    mutationFn: () => voidSettlement(shown?.id ?? '', reason.trim()),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: groupKeys.all });
      await queryClient.invalidateQueries({ queryKey: ['bill'] });
      toast('Payment cancelled', 'success', 'It stays in the list, crossed out, and no longer counts.');
      onClose();
    },
    onError: (e) => {
      toast("Payment wasn't cancelled", 'error', e.message);
    },
  });
  return (
    <Sheet
      open={settlement !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Cancel payment"
      {...(shown
        ? {
            description: `${names.get(shown.fromId) ?? 'Member'} to ${names.get(shown.toId) ?? 'member'}, ${formatPaise(shown.amount)} on ${dayLabel(shown.paidOn)}`,
          }
        : {})}
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (reason.trim().length >= 3) cancel.mutate();
        }}
      >
        <p className="text-small text-ink-muted">
          Use this for a payment recorded by mistake. It stays in the list for the record but no longer counts
          towards anyone&apos;s bill.
        </p>
        <Input
          label="Reason"
          placeholder="Entered twice, wrong amount…"
          maxLength={200}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
          }}
        />
        <div className="grid gap-2 sm:grid-cols-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Keep it
          </Button>
          <Button
            type="submit"
            variant="danger"
            leadingIcon={<Ban className="size-4" />}
            loading={cancel.isPending}
            disabled={reason.trim().length < 3}
          >
            Cancel payment
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
