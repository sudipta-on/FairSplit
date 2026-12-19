import { ChevronRight, ReceiptText } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { cn } from '@/lib/cn';
import { formatPaise } from '@/lib/money';
import { dayLabel, monthLabel, type Dashboard, type Expense } from './api';
import { SectionTitle } from './SectionTitle';
import { ExpenseIcon } from './scope';

const pct = (part: bigint, whole: bigint) => (whole > 0n ? Number((part * 1000n) / whole) / 10 : 0);

function dateParts(date: string) {
  const [y = 1970, m = 1, d = 1] = date.split('-').map(Number);
  const when = new Date(Date.UTC(y, m - 1, d));
  return {
    day: String(d),
    weekday: new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(when),
  };
}

/**
 * A member's month, expense by expense: what each cost, their share of it and, only where they paid,
 * what they paid. Never who else paid; the server doesn't send it to members.
 */
export function MemberExpenses({
  data,
  memberId,
  onOpen,
}: {
  data: Dashboard;
  memberId: string;
  onOpen: (expense: Expense) => void;
}) {
  const groupTotal = data.expenses.reduce((sum, e) => sum + e.amount, 0n);
  const shareOf = (e: Expense) => e.shares.find((s) => s.memberId === memberId)?.amount;
  const paidOf = (e: Expense) =>
    e.payers.filter((p) => p.memberId === memberId).reduce((sum, p) => sum + p.amount, 0n);
  const myTotal = data.expenses.reduce((sum, e) => sum + (shareOf(e) ?? 0n), 0n);
  const inCount = data.expenses.filter((e) => (shareOf(e) ?? 0n) > 0n).length;
  const paidCount = data.expenses.filter((e) => paidOf(e) > 0n).length;
  const byDay = new Map<string, Expense[]>();
  for (const e of data.expenses) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  const myPct = pct(myTotal, groupTotal);

  return (
    <Card padding="none" className="self-start overflow-hidden">
      <div className="px-4 pt-4 pb-4 md:px-5">
        <SectionTitle
          icon={<ReceiptText />}
          title="Your expenses"
          note={`${monthLabel(data.month)}, ${String(data.expenses.length)} ${data.expenses.length === 1 ? 'expense' : 'expenses'}`}
        />
      </div>

      {data.expenses.length === 0 ? (
        <EmptyState
          icon={<ReceiptText />}
          title={`Nothing in ${monthLabel(data.month)}`}
          description="Expenses the moderator adds for this month will show here, with your share of each."
        />
      ) : (
        <>
          {/* The month in one line: their part of everything the group spent. */}
          <div className="border-line bg-surface-sunken/50 mx-4 mb-4 rounded-2xl border p-4 md:mx-5">
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
              <div>
                <p className="text-caption text-ink-muted font-medium">Your share this month</p>
                <p className="font-display tabular text-[1.5rem] leading-tight font-semibold tracking-[-0.02em]">
                  {formatPaise(myTotal)}
                </p>
              </div>
              <p className="text-small text-ink-muted tabular">
                of {formatPaise(groupTotal)} spent, {myPct >= 10 ? myPct.toFixed(0) : myPct.toFixed(1)}%
              </p>
            </div>
            <div
              className="bg-line/70 mt-3 h-2 overflow-hidden rounded-full"
              role="img"
              aria-label={`Your share is ${myPct.toFixed(1)}% of the month`}
            >
              <div
                className="bg-accent h-full rounded-full transition-[width] duration-500"
                style={{ width: `${String(Math.min(100, myPct))}%` }}
              />
            </div>
            <p className="text-caption text-ink-muted mt-2">
              You&apos;re in {inCount} of {data.expenses.length}
              {paidCount > 0 && `, and paid for ${String(paidCount)}`}
            </p>
          </div>

          <ol className="pb-3">
            {[...byDay.entries()].map(([day, expenses]) => {
              const parts = dateParts(day);
              return (
                <li
                  key={day}
                  aria-label={dayLabel(day)}
                  className="grid grid-cols-[2.5rem_1fr] gap-x-1 px-2 sm:grid-cols-[3.25rem_1fr] md:px-3"
                >
                  {/* A date rail down the left: the day, then a line to the next one. */}
                  <div className="flex flex-col items-center pt-3">
                    <span className="font-display tabular text-[1.15rem] leading-none font-semibold">
                      {parts.day}
                    </span>
                    <span className="text-caption text-ink-muted mt-0.5">{parts.weekday}</span>
                    <span className="bg-line mt-2 w-px flex-1" aria-hidden="true" />
                  </div>
                  <ul className="flex min-w-0 flex-col gap-1.5 py-1.5">
                    {expenses.map((e) => {
                      const share = shareOf(e);
                      const paid = paidOf(e);
                      const inIt = share !== undefined && share > 0n;
                      const ways = e.shareCount;
                      return (
                        <li key={e.id}>
                          <button
                            type="button"
                            onClick={() => {
                              onOpen(e);
                            }}
                            className={cn(
                              'group rounded-control flex w-full items-center gap-3 p-2.5 text-left transition-colors',
                              'hover:bg-surface-sunken focus-visible:outline-accent focus-visible:outline-2',
                              !inIt && 'opacity-70',
                            )}
                          >
                            <span className="hidden sm:block">
                              <ExpenseIcon />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium">{e.title}</span>
                              <span className="mt-1 flex flex-wrap items-center gap-1.5">
                                <span className="text-caption text-ink-muted tabular">
                                  {formatPaise(e.amount)}, split {ways} {ways === 1 ? 'way' : 'ways'}
                                </span>
                                {paid > 0n && (
                                  <span className="bg-receive/12 text-receive text-caption tabular rounded-full px-2 py-0.5 font-semibold">
                                    You paid {formatPaise(paid)}
                                  </span>
                                )}
                              </span>
                              {inIt && (
                                <span
                                  className="bg-line/70 mt-2 block h-1 max-w-48 overflow-hidden rounded-full"
                                  aria-hidden="true"
                                >
                                  <span
                                    className="bg-accent/80 block h-full rounded-full"
                                    style={{ width: `${String(Math.max(3, pct(share, e.amount)))}%` }}
                                  />
                                </span>
                              )}
                            </span>
                            <span className="flex shrink-0 flex-col items-end">
                              <span className={cn('tabular font-semibold', !inIt && 'text-ink-muted')}>
                                {inIt ? formatPaise(share) : '—'}
                              </span>
                              <span className="text-caption text-ink-muted">
                                {inIt ? 'your share' : 'not in it'}
                              </span>
                            </span>
                            <ChevronRight
                              className="text-ink-subtle size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
                              aria-hidden="true"
                            />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </Card>
  );
}
