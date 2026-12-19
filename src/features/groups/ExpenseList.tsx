import type { ReactNode } from 'react';
import { Pencil, ReceiptText } from 'lucide-react';
import { SectionTitle } from './SectionTitle';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { formatPaise } from '@/lib/money';
import { dayLabel, monthLabel, type Dashboard, type Expense } from './api';
import { ExpenseIcon } from './scope';

/** The month's expenses grouped by day, with one person's share of each. */
export function ExpenseList({
  data,
  viewerId,
  asViewer = false,
  title,
  onOpen,
  onEdit,
  emptyAction,
}: {
  data: Dashboard;
  /** Whose share to show; defaults to the signed-in person. */
  viewerId?: string;
  /** Word it as that person sees it ("you", "your share"), as in a moderator's member preview. */
  asViewer?: boolean;
  title: string;
  onOpen: (expense: Expense) => void;
  onEdit: ((expense: Expense) => void) | undefined;
  emptyAction: ReactNode;
}) {
  const names = new Map(data.members.map((m) => [m.id, m.name]));
  const me = viewerId ?? data.me.memberId;
  const you = asViewer || me === data.me.memberId;
  const byDay = new Map<string, Expense[]>();
  for (const e of data.expenses) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);

  return (
    <Card padding="none" className="self-start">
      <div className="px-4 pt-4 pb-3 md:px-5">
        <SectionTitle
          icon={<ReceiptText />}
          title={title}
          note={`${monthLabel(data.month)}, ${String(data.expenses.length)} ${data.expenses.length === 1 ? 'expense' : 'expenses'}`}
        />
      </div>
      {data.expenses.length === 0 ? (
        <EmptyState
          icon={<ReceiptText />}
          title={`Nothing in ${monthLabel(data.month)}`}
          description={
            emptyAction !== undefined
              ? 'Add what the group spends and FairSplit works out who owes what.'
              : 'Expenses the moderator adds for this month will show here.'
          }
          {...(emptyAction !== undefined ? { action: emptyAction } : {})}
        />
      ) : (
        <div className="pb-2">
          {[...byDay.entries()].map(([day, expenses]) => (
            <section key={day} aria-label={dayLabel(day)}>
              <h3 className="text-caption text-ink-muted bg-surface-sunken/60 px-4 py-1.5 font-medium md:px-5">
                {dayLabel(day)}
              </h3>
              <ul>
                {expenses.map((e) => {
                  const payer =
                    e.payers.length > 1
                      ? `${String(e.payers.length)} people`
                      : e.payers[0]?.memberId === me
                        ? you
                          ? 'you'
                          : (names.get(me) ?? 'them')
                        : (names.get(e.payers[0]?.memberId ?? '') ?? 'someone');
                  const share = e.shares.find((s) => s.memberId === me)?.amount;
                  return (
                    <li key={e.id} className="flex items-center">
                      <button
                        type="button"
                        onClick={() => {
                          onOpen(e);
                        }}
                        className="hover:bg-surface-sunken flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left transition-colors md:pl-5"
                      >
                        <ExpenseIcon />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{e.title}</span>
                          <span className="text-small text-ink-muted block truncate">Paid by {payer}</span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end pr-2">
                          <span className="tabular font-semibold">{formatPaise(e.amount)}</span>
                          <span className="text-caption text-ink-muted tabular">
                            {share !== undefined
                              ? `${you ? 'your' : 'their'} share ${formatPaise(share)}`
                              : 'not in it'}
                          </span>
                        </span>
                      </button>
                      {onEdit ? (
                        <span className="pr-2 md:pr-3">
                          <IconButton
                            label={`Edit ${e.title}`}
                            icon={<Pencil className="size-4" />}
                            onClick={() => {
                              onEdit(e);
                            }}
                          />
                        </span>
                      ) : (
                        <span className="w-2 md:w-3" />
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Card>
  );
}
