import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, FileText, HandCoins, Lock, Pencil, Table2, Users } from 'lucide-react';
import { SectionTitle } from './SectionTitle';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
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
  type Dashboard,
  type Expense,
  type Member,
} from './api';
import { BalanceFigure } from './BalanceFigure';
import { BillSheet } from './BillSheet';
import { GroupPicker } from './GroupPicker';
import { MonthPicker } from './MonthPicker';
import { useDashboard, useGroupScope, useMonthParam } from './scope';
import { SettleSheet } from './SettleSheet';
import { ExpenseSheet } from './ExpenseSheet';
import { GenerateBillsButton } from './GenerateBills';
import { ShareEditor } from './ShareEditor';

/**
 * The month as a ledger: every expense against every member. A moderator can type a member's share
 * straight into a cell; the rest of that expense is then shared by the others in their ratio.
 */
export function LedgerView() {
  const { group } = useGroupScope();
  const [month, setMonth] = useMonthParam();
  const dashboard = useDashboard(group.id, month);
  const history = useQuery({ queryKey: groupKeys.history(group.id), queryFn: () => fetchHistory(group.id) });
  const activeMonths = useMemo(() => new Set(history.data?.map((h) => h.month)), [history.data]);
  const data = dashboard.data;

  return (
    <StaffPage>
      <StaffPageHeader
        title="Monthly ledger"
        description="Every member against every expense. Tap a share to set fixed amounts and ratios together."
        actions={
          <>
            <GroupPicker />
            <MonthPicker month={month} onChange={setMonth} activeMonths={activeMonths} />
            {group.status === 'active' && <GenerateBillsButton groupId={group.id} month={month} />}
          </>
        }
      />
      {dashboard.isPending ? (
        <Skeleton className="rounded-card h-96" />
      ) : dashboard.isError || !data ? (
        <Card padding="lg">
          <p className="font-medium">Couldn&apos;t load this month.</p>
          <Button className="mt-4" variant="secondary" onClick={() => void dashboard.refetch()}>
            Try again
          </Button>
        </Card>
      ) : (
        <div className={cn('flex flex-col gap-5', dashboard.isPlaceholderData && 'opacity-60')}>
          <LedgerTable data={data} />
          <LedgerPanel data={data} variant="full" />
        </div>
      )}
    </StaffPage>
  );
}

function LedgerTable({ data }: { data: Dashboard }) {
  const { group, isModerator } = useGroupScope();
  const editable = isModerator && group.status === 'active' && data.closedAt === null;
  const members = data.members.filter(
    (m) => m.status !== 'inactive' || data.expenses.some((e) => e.shares.some((s) => s.memberId === m.id)),
  );
  const expenses = [...data.expenses].sort(
    (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
  );
  const [cell, setCell] = useState<{ expense: Expense; member: Member } | null>(null);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const names = new Map(data.members.map((m) => [m.id, m.name]));

  if (expenses.length === 0) {
    return (
      <Card padding="none">
        <EmptyState
          icon={<FileText />}
          title={`No expenses in ${monthLabel(data.month)}`}
          description="Expenses added for this month show here, one column each, with every member's share."
        />
      </Card>
    );
  }

  const totals = new Map<string, bigint>();
  for (const e of expenses)
    for (const s of e.shares) totals.set(s.memberId, (totals.get(s.memberId) ?? 0n) + s.amount);
  const grand = expenses.reduce((sum, e) => sum + e.amount, 0n);
  const payerLabel = (e: Expense) =>
    e.payers.length > 1
      ? `${String(e.payers.length)} people`
      : (names.get(e.payers[0]?.memberId ?? '') ?? 'someone');
  const stickyCell =
    'bg-surface sticky left-0 z-10 shadow-[1px_0_0_var(--line)] min-w-[8.5rem] max-w-[8.5rem] sm:min-w-[13rem] sm:max-w-[13rem]';

  return (
    <Card padding="none" className="min-w-0 overflow-hidden">
      <div className="px-4 pt-4 pb-4 md:px-5">
        <SectionTitle
          icon={<Table2 />}
          title="Shares by member"
          note={`${String(expenses.length)} ${expenses.length === 1 ? 'expense' : 'expenses'}, ${formatPaise(grand)} in ${monthLabel(data.month)}. Scroll sideways for more.`}
          aside={
            !editable ? (
              <span className="text-small text-ink-muted flex items-center gap-1.5">
                <Lock className="size-3.5" aria-hidden="true" />
                {data.closedAt !== null ? 'Month closed' : 'Read-only'}
              </span>
            ) : undefined
          }
        />
      </div>
      <div className="overflow-x-auto overscroll-x-contain">
        <table className="text-small w-max min-w-full border-separate border-spacing-0">
          <thead>
            <tr className="text-caption text-ink-muted">
              <th
                scope="col"
                className={cn(
                  stickyCell,
                  'border-line border-y px-4 py-2 text-left align-bottom font-medium md:px-5',
                )}
              >
                Member
              </th>
              {expenses.map((e) => (
                <th
                  key={e.id}
                  scope="col"
                  className="border-line min-w-[7.5rem] border-y px-1.5 py-1.5 text-right align-bottom font-normal sm:min-w-[8.5rem]"
                >
                  <button
                    type="button"
                    disabled={!editable}
                    onClick={() => {
                      setEditing(e);
                      setEditorOpen(true);
                    }}
                    title={editable ? `Edit ${e.title}` : e.title}
                    className={cn(
                      'rounded-control group bg-surface-sunken/60 flex w-full flex-col items-end gap-0.5 px-2.5 py-2 text-right transition-colors',
                      editable && 'hover:bg-accent-soft cursor-pointer',
                    )}
                  >
                    <span className="text-ink flex max-w-[8rem] items-center gap-1 text-[0.8125rem] font-semibold">
                      {editable && (
                        <Pencil
                          className="text-accent size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
                          aria-hidden="true"
                        />
                      )}
                      <span className="truncate">{e.title}</span>
                    </span>
                    <span className="tabular font-display text-ink text-[0.95rem] font-semibold">
                      {formatPaise(e.amount)}
                    </span>
                    <span className="max-w-[8rem] truncate">
                      {dayLabel(e.date)}, {payerLabel(e)}
                    </span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id} className="group/row even:[&>td]:bg-surface-sunken/25">
                <th
                  scope="row"
                  className={cn(stickyCell, 'border-line border-b px-4 py-2 text-left font-normal md:px-5')}
                >
                  <span className="flex items-center gap-2.5">
                    <span className="hidden sm:contents">
                      <Avatar name={m.name} avatarId={m.avatarId} size="sm" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {m.id === data.me.memberId ? `${m.name} (you)` : m.name}
                      </span>
                      <span className="text-caption text-ink-muted tabular block">
                        {formatPaise(totals.get(m.id) ?? 0n)}
                        <span className="hidden sm:inline"> this month</span>
                      </span>
                    </span>
                  </span>
                </th>
                {expenses.map((e) => {
                  const line = e.shares.find((s) => s.memberId === m.id);
                  // Ratios arrive cleaned ("1", "1.5"); an equal part needs no label.
                  const ratio =
                    line?.kind === 'weighted' && line.weight !== null && Number(line.weight) !== 1
                      ? line.weight
                      : null;
                  return (
                    <td
                      key={e.id}
                      className="border-line group-hover/row:bg-surface-sunken/40 border-b px-1.5 py-1 text-right"
                    >
                      <button
                        type="button"
                        disabled={!editable}
                        aria-label={`${m.name}'s share of ${e.title}: ${line ? formatPaise(line.amount) : 'not in it'}${editable ? '. Change' : ''}`}
                        onClick={() => {
                          setCell({ expense: e, member: m });
                        }}
                        className={cn(
                          'tabular rounded-control inline-flex h-11 w-full flex-col items-end justify-center px-2 transition-colors',
                          editable && 'hover:bg-accent-soft hover:text-accent cursor-pointer',
                          !line && 'text-ink-subtle',
                        )}
                      >
                        <span className="font-medium">{line ? formatPaise(line.amount) : '–'}</span>
                        {line?.kind === 'fixed' ? (
                          <span className="bg-accent-soft text-accent mt-0.5 rounded-full px-1.5 text-[0.6875rem] leading-4 font-medium">
                            Fixed
                          </span>
                        ) : ratio !== null ? (
                          <span className="bg-surface-sunken text-ink-muted mt-0.5 rounded-full px-1.5 text-[0.6875rem] leading-4 font-medium">
                            ×{ratio}
                          </span>
                        ) : null}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <th scope="row" className={cn(stickyCell, 'px-4 py-2.5 text-left md:px-5')}>
                Total <span className="text-ink-muted tabular font-normal">{formatPaise(grand)}</span>
              </th>
              {expenses.map((e) => (
                <td key={e.id} className="tabular px-3.5 py-2.5 text-right">
                  {formatPaise(e.amount)}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="text-caption text-ink-muted flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 md:px-5">
        <span className="inline-flex items-center gap-1.5">
          <span className="bg-accent-soft text-accent rounded-full px-1.5 text-[0.6875rem] leading-4 font-medium">
            Fixed
          </span>
          an exact amount; the rest is split by ratio
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="bg-surface-sunken text-ink-muted rounded-full px-1.5 text-[0.6875rem] leading-4 font-medium">
            ×1.5
          </span>
          a split ratio (no label means an equal part)
        </span>
        {editable && <span>Tap a share to edit the whole split, or an expense to edit it.</span>}
      </p>
      {editable && (
        <>
          <ShareEditor
            target={cell}
            dashboard={data}
            onClose={() => {
              setCell(null);
            }}
            onEditExpense={(e) => {
              setEditing(e);
              setEditorOpen(true);
            }}
          />
          <ExpenseSheet
            open={editorOpen}
            onOpenChange={setEditorOpen}
            dashboard={data}
            expense={editing}
            month={data.month}
          />
        </>
      )}
    </Card>
  );
}

/**
 * Per-member figures for the month: previous due, share, paid, payments and what is still due.
 * "short" is the dashboard's ledger book; "full" adds bill and settle buttons for each member.
 */
export function LedgerPanel({ data, variant }: { data: Dashboard; variant: 'short' | 'full' }) {
  const { group, isModerator } = useGroupScope();
  const [billFor, setBillFor] = useState<Member | null>(null);
  const [settleFor, setSettleFor] = useState<string | null>(null);
  const [settleOpen, setSettleOpen] = useState(false);
  const canSettle = isModerator && group.status === 'active' && data.closedAt === null;
  const rows = data.members
    .map((m) => ({ member: m, row: ledgerRow(m.id, data.activity.get(m.id) ?? noActivity) }))
    .filter(({ member, row }) => member.status !== 'inactive' || row.share !== 0n || row.due !== 0n);
  const totalDue = rows.reduce((sum, r) => sum + r.row.due, 0n);
  const totalRefund = rows.reduce((sum, r) => sum + (r.row.closing > 0n ? r.row.closing : 0n), 0n);
  const totalCredits = rows.reduce((sum, r) => sum + (r.row.credits > 0n ? r.row.credits : 0n), 0n);

  return (
    <Card padding="none" className={variant === 'short' ? 'self-start' : undefined}>
      <div className="flex items-start justify-between gap-3 px-4 pt-4 md:px-5">
        <SectionTitle
          icon={variant === 'short' ? <BookOpen /> : <Users />}
          title={variant === 'short' ? 'Ledger Book' : 'Members'}
          note={
            <>
              {totalDue > 0n
                ? `${formatPaise(totalDue)} still due`
                : totalRefund > 0n
                  ? 'Nobody owes the group'
                  : 'Everyone is settled'}
              {totalRefund > 0n ? `, ${formatPaise(totalRefund)} to pay back` : ''}
              {totalCredits > 0n ? `, ${formatPaise(totalCredits)} received` : ''}
            </>
          }
        />
        {canSettle && (
          <Button
            size="sm"
            leadingIcon={<HandCoins className="size-4" />}
            onClick={() => {
              setSettleFor(null);
              setSettleOpen(true);
            }}
          >
            Settle bills
          </Button>
        )}
      </div>
      {variant === 'short' ? (
        <div className="mt-3 overflow-x-auto">
          <table className="text-small w-full">
            <thead>
              <tr className="text-caption text-ink-muted border-line border-y">
                <th scope="col" className="px-4 py-2 text-left font-medium md:px-5">
                  Member
                </th>
                <th scope="col" className="px-2 py-2 text-right font-medium">
                  Share
                </th>
                <th scope="col" className="hidden px-2 py-2 text-right font-medium sm:table-cell">
                  Credits
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium md:px-5">
                  Balance
                </th>
              </tr>
            </thead>
            <tbody className="divide-line divide-y">
              {rows.map(({ member, row }) => (
                <tr key={member.id}>
                  <th scope="row" className="px-4 py-2.5 text-left font-medium md:px-5">
                    <span className="flex items-center gap-2">
                      <Avatar name={member.name} avatarId={member.avatarId} size="xs" />
                      <span className="max-w-[7rem] truncate">
                        {member.id === data.me.memberId ? 'You' : member.name}
                      </span>
                    </span>
                  </th>
                  <td className="tabular px-2 py-2.5 text-right">{formatPaise(row.share)}</td>
                  <td className="tabular text-receive hidden px-2 py-2.5 text-right sm:table-cell">
                    {row.credits > 0n ? formatPaise(row.credits) : '–'}
                  </td>
                  <td className="px-4 py-2.5 text-right md:px-5">
                    <BalanceFigure row={row} layout="stacked" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="border-line mt-3 grid border-t sm:grid-cols-2 2xl:grid-cols-4">
          {rows.map(({ member, row }) => (
            <li
              key={member.id}
              className="border-line border-b px-4 py-4 sm:border-r md:px-5 sm:[&:nth-child(2n)]:border-r-0 2xl:[&:nth-child(2n)]:border-r 2xl:[&:nth-child(4n)]:border-r-0"
            >
              <div className="flex items-center gap-2.5">
                <Avatar name={member.name} avatarId={member.avatarId} size="sm" />
                <span className="min-w-0 flex-1 truncate font-medium">
                  {member.id === data.me.memberId ? `${member.name} (you)` : member.name}
                </span>
                <BalanceFigure row={row} />
              </div>
              <dl className="text-caption text-ink-muted bg-surface-sunken/50 rounded-control mt-3 grid grid-cols-2 gap-x-3 gap-y-2 p-2.5 lg:grid-cols-4">
                <div>
                  <dt>Prev. due</dt>
                  <dd className="tabular text-ink">{formatPaise(row.previousDue)}</dd>
                </div>
                <div>
                  <dt>Share</dt>
                  <dd className="tabular text-ink">{formatPaise(row.share)}</dd>
                </div>
                <div>
                  <dt>Paid</dt>
                  <dd className="tabular text-ink">{formatPaise(row.paid)}</dd>
                </div>
                <div>
                  <dt>{row.credits < 0n ? 'Received' : 'Credits'}</dt>
                  <dd className="tabular text-ink">
                    {formatPaise(row.credits < 0n ? -row.credits : row.credits)}
                  </dd>
                </div>
              </dl>
              {(isModerator || member.id === data.me.memberId) && (
                <div className="mt-2.5 flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    leadingIcon={<FileText className="size-3.5" />}
                    onClick={() => {
                      setBillFor(member);
                    }}
                  >
                    Bill with QR
                  </Button>
                  {canSettle && (
                    <Button
                      size="sm"
                      variant="ghost"
                      leadingIcon={<HandCoins className="size-3.5" />}
                      onClick={() => {
                        setSettleFor(member.id);
                        setSettleOpen(true);
                      }}
                    >
                      {row.closing > 0n && member.id !== data.group.collectorId ? 'Pay back' : 'Settle'}
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <BillSheet
        member={billFor}
        people={data.members.filter((m) => m.status !== 'inactive')}
        initialMonth={data.month}
        onClose={() => {
          setBillFor(null);
        }}
      />
      {canSettle && (
        <SettleSheet open={settleOpen} onOpenChange={setSettleOpen} dashboard={data} memberId={settleFor} />
      )}
    </Card>
  );
}
