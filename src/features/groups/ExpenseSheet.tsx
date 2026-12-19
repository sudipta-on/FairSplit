import { useId, useMemo, useState, type SyntheticEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { parseRupees } from '@shared/money.ts';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import { Select, Textarea } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import { formatPaise } from '@/lib/money';
import {
  currentMonth,
  groupKeys,
  monthLabel,
  saveExpense,
  todayInIndia,
  type Dashboard,
  type Expense,
  type Member,
} from './api';
import {
  buildPayers,
  buildSplit,
  defaultSplit,
  paiseToInput,
  splitStateFrom,
  type PayerState,
  type SplitMode,
  type SplitState,
} from './split';

const AMOUNT_PROBLEM: Record<string, string> = {
  empty: 'Enter the amount.',
  invalid: 'Enter an amount like 450 or 449.50.',
  too_many_decimals: 'Use at most two digits after the point.',
  not_positive: 'The amount must be more than zero.',
  too_large: 'The most one expense can be is ₹10,00,000.',
};

const MODE_HELP: Record<SplitMode, string> = {
  equal: 'Everyone ticked pays the same.',
  shares:
    'Starts from each member’s default ratio. 2 shares pay twice as much as 1; change any of them here.',
  percent: 'Give each person a percentage. They must add up to 100.',
  exact: 'Type a fixed amount for anyone who owes a set part. People left blank share what’s left equally.',
};

/** A sensible date for a new expense in the month being viewed. */
function defaultDate(month: string): string {
  const today = todayInIndia();
  return month === currentMonth() || today.startsWith(month.slice(0, 7)) ? today : month;
}

export function ExpenseSheet({
  open,
  onOpenChange,
  dashboard,
  expense,
  month,
  prefill,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dashboard: Dashboard;
  /** The expense to edit; null to add a new one. */
  expense: Expense | null;
  month: string;
  /** Starting values for a new expense, e.g. from a member's request to be paid back. */
  prefill?: ExpensePrefill | null | undefined;
  /** Runs after a successful save, before the sheet closes. */
  onSaved?: (() => Promise<void>) | undefined;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={expense ? 'Edit expense' : 'Add expense'}
      description={
        expense ? 'Everyone in the group can see what changed.' : 'Shares are worked out to the paisa.'
      }
    >
      <ExpenseForm
        dashboard={dashboard}
        expense={expense}
        month={month}
        prefill={expense ? null : (prefill ?? null)}
        onSaved={onSaved}
        onDone={() => {
          onOpenChange(false);
        }}
      />
    </Sheet>
  );
}

export interface ExpensePrefill {
  title: string;
  amount: bigint;
  date: string;
  payerId: string;
  notes: string;
}

function ExpenseForm({
  dashboard,
  expense,
  month,
  prefill,
  onSaved,
  onDone,
}: {
  dashboard: Dashboard;
  expense: Expense | null;
  month: string;
  prefill: ExpensePrefill | null;
  onSaved: (() => Promise<void>) | undefined;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const formId = useId();
  const me = dashboard.me.memberId;

  // Active members in group order, plus anyone already on the expense being edited.
  const people = useMemo(() => {
    const onExpense = new Set([
      ...(expense?.payers.map((p) => p.memberId) ?? []),
      ...(expense?.shares.map((s) => s.memberId) ?? []),
    ]);
    return dashboard.members.filter((m) => m.status !== 'inactive' || onExpense.has(m.id));
  }, [dashboard.members, expense]);
  const ids = useMemo(() => people.map((m) => m.id), [people]);
  const nameOf = (m: Member) => (m.id === me ? `${m.name} (you)` : m.name);

  const [amount, setAmount] = useState(
    expense ? paiseToInput(expense.amount) : prefill ? paiseToInput(prefill.amount) : '',
  );
  const [title, setTitle] = useState(expense?.title ?? prefill?.title ?? '');
  const [date, setDate] = useState(expense?.date ?? prefill?.date ?? defaultDate(month));
  const [notes, setNotes] = useState(expense?.notes ?? prefill?.notes ?? '');
  const [payer, setPayer] = useState<PayerState>(() => {
    if (expense && expense.payers.length > 1)
      return {
        multiple: true,
        single: me,
        amounts: Object.fromEntries(expense.payers.map((p) => [p.memberId, paiseToInput(p.amount)])),
      };
    const defaultPayer =
      prefill !== null && ids.includes(prefill.payerId)
        ? prefill.payerId
        : dashboard.group.defaultPayerId !== null && ids.includes(dashboard.group.defaultPayerId)
          ? dashboard.group.defaultPayerId
          : me;
    return { multiple: false, single: expense?.payers[0]?.memberId ?? defaultPayer, amounts: {} };
  });
  const [split, setSplit] = useState<SplitState>(() =>
    expense ? splitStateFrom(expense.spec, expense.method, ids) : defaultSplit(people),
  );
  const [submitted, setSubmitted] = useState(false);

  const parsedAmount = parseRupees(amount);
  const total = parsedAmount.ok ? parsedAmount.paise : null;
  const splitResult = total !== null ? buildSplit(total, split, ids) : null;
  const payerResult = total !== null ? buildPayers(total, payer) : null;
  const shareOf = new Map(splitResult?.ok ? splitResult.lines.map((l) => [l.memberId, l.amountPaise]) : []);

  const amountError = submitted && !parsedAmount.ok ? AMOUNT_PROBLEM[parsedAmount.reason] : undefined;
  const titleError = submitted && title.trim() === '' ? 'Say what it was for, like “Groceries”.' : undefined;

  const save = useMutation({
    mutationFn: saveExpense,
    onSuccess: async () => {
      if (onSaved) await onSaved();
      await queryClient.invalidateQueries({ queryKey: groupKeys.all });
      const savedMonth = `${date.slice(0, 7)}-01`;
      toast(
        expense ? 'Expense saved' : 'Expense added',
        'success',
        savedMonth !== month
          ? `It's dated ${monthLabel(savedMonth)}, so it shows under that month.`
          : undefined,
      );
      onDone();
    },
    onError: (error) => {
      toast(expense ? "Expense wasn't saved" : "Expense wasn't added", 'error', error.message);
    },
  });

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (total === null || title.trim() === '') return;
    if (!payerResult?.ok) {
      toast('Check who paid', 'warning', payerResult?.message);
      return;
    }
    if (!splitResult?.ok) {
      toast('Check the split', 'warning', splitResult?.message);
      return;
    }
    save.mutate({
      groupId: dashboard.group.id,
      expenseId: expense?.id ?? null,
      expectedVersion: expense?.version ?? null,
      title: title.trim(),
      // Categories are no longer asked for; an edited expense keeps whatever it had.
      ...(expense ? { category: expense.category } : {}),
      notes: notes.trim(),
      amount: total,
      date,
      split: splitResult.server,
      payers: payerResult.payers,
    });
  };

  const splitError = splitResult && !splitResult.ok ? splitResult : null;
  const payerError = payerResult && !payerResult.ok ? payerResult : null;

  return (
    <form id={formId} noValidate onSubmit={submit} className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-[1fr_1.4fr]">
        <Input
          label="Amount"
          leading="₹"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={amount}
          error={amountError}
          onChange={(event) => {
            setAmount(event.target.value);
          }}
          className="[&_input]:font-display [&_input]:text-[1.25rem] [&_input]:font-semibold"
        />
        <Input
          label="What for"
          placeholder="Groceries, rent, dinner…"
          maxLength={80}
          value={title}
          error={titleError}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
        />
        <Input
          label="Date"
          type="date"
          value={date}
          required
          onChange={(event) => {
            setDate(event.target.value);
          }}
        />
      </div>

      <section className="flex flex-col gap-3" aria-labelledby={`${formId}-paid`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={`${formId}-paid`} className="font-semibold">
            Paid by
          </h3>
          <Segmented
            label="How many people paid"
            value={payer.multiple ? 'many' : 'one'}
            onChange={(value) => {
              setPayer((p) => ({ ...p, multiple: value === 'many' }));
            }}
            options={[
              { value: 'one', label: 'One person' },
              { value: 'many', label: 'Several people' },
            ]}
          />
        </div>
        {!payer.multiple ? (
          <Select
            label="Who paid"
            className="[&>label]:sr-only"
            value={payer.single}
            options={people.map((m) => ({ value: m.id, label: nameOf(m) }))}
            onChange={(event) => {
              setPayer((p) => ({ ...p, single: event.target.value }));
            }}
          />
        ) : (
          <div className="border-line divide-line rounded-control divide-y border">
            {people.map((m) => (
              <label key={m.id} className="flex items-center gap-3 px-3 py-2">
                <Avatar name={m.name} avatarId={m.avatarId} size="sm" />
                <span className="text-small min-w-0 flex-1 truncate font-medium">{nameOf(m)}</span>
                <span className="bg-surface border-line-strong focus-within:border-accent flex h-10 w-32 items-center gap-1 rounded-[10px] border px-2.5">
                  <span className="text-ink-muted text-small">₹</span>
                  <input
                    aria-label={`Amount ${m.name} paid`}
                    inputMode="decimal"
                    placeholder="0"
                    value={payer.amounts[m.id] ?? ''}
                    onChange={(event) => {
                      const value = event.target.value;
                      setPayer((p) => ({ ...p, amounts: { ...p.amounts, [m.id]: value } }));
                    }}
                    className="tabular w-full min-w-0 bg-transparent text-right outline-none"
                  />
                </span>
              </label>
            ))}
          </div>
        )}
        {payer.multiple && payerError && total !== null && (
          <p className={cn('text-small', submitted ? 'text-owe' : 'text-ink-muted')} role="status">
            {payerError.message}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby={`${formId}-split`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={`${formId}-split`} className="font-semibold">
            Split
          </h3>
          <Segmented
            label="How to split"
            value={split.mode}
            onChange={(mode) => {
              setSplit((s) => ({ ...s, mode }));
            }}
            options={[
              { value: 'equal', label: 'Equally' },
              { value: 'shares', label: 'Shares' },
              { value: 'percent', label: '%' },
              { value: 'exact', label: 'Amounts' },
            ]}
          />
        </div>
        <p className="text-small text-ink-muted">{MODE_HELP[split.mode]}</p>

        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <p className="text-small font-medium whitespace-nowrap">
            Who&apos;s in{' '}
            <span className="text-ink-muted font-normal">
              ({split.included.filter((id) => ids.includes(id)).length} of {ids.length})
            </span>
          </p>
          <div className="-mr-2 flex gap-0.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setSplit(defaultSplit(people.filter((m) => m.status !== 'inactive')));
              }}
            >
              Default ratios
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setSplit((s) => ({ ...s, included: ids }));
              }}
            >
              Everyone
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setSplit((s) => ({ ...s, included: [] }));
              }}
            >
              Clear
            </Button>
          </div>
        </div>

        <ul className="border-line divide-line rounded-control divide-y border">
          {people.map((m) => {
            const included = split.included.includes(m.id);
            const flagged = splitError?.memberId === m.id && (submitted || split.mode !== 'equal');
            const field =
              split.mode === 'shares'
                ? { key: 'shares' as const, suffix: '×', placeholder: '1', label: `Shares for ${m.name}` }
                : split.mode === 'percent'
                  ? {
                      key: 'percents' as const,
                      suffix: '%',
                      placeholder: '0',
                      label: `Percentage for ${m.name}`,
                    }
                  : split.mode === 'exact'
                    ? {
                        key: 'exact' as const,
                        suffix: '₹',
                        placeholder: 'rest',
                        label: `Amount for ${m.name}`,
                      }
                    : null;
            const share = shareOf.get(m.id);
            return (
              <li key={m.id} className={cn('flex items-center gap-3 px-3 py-2', !included && 'opacity-60')}>
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    checked={included}
                    onChange={() => {
                      setSplit((s) => ({
                        ...s,
                        included: included ? s.included.filter((id) => id !== m.id) : [...s.included, m.id],
                      }));
                    }}
                    className="accent-accent size-5 shrink-0"
                  />
                  <Avatar name={m.name} avatarId={m.avatarId} size="sm" />
                  <span className="text-small min-w-0 truncate font-medium">{nameOf(m)}</span>
                </label>
                {field && included && (
                  <span
                    className={cn(
                      'bg-surface focus-within:border-accent flex h-10 w-24 items-center gap-1 rounded-[10px] border px-2.5',
                      flagged ? 'border-owe' : 'border-line-strong',
                    )}
                  >
                    {field.suffix === '₹' && <span className="text-ink-muted text-small">₹</span>}
                    <input
                      aria-label={field.label}
                      aria-invalid={flagged || undefined}
                      inputMode="decimal"
                      placeholder={field.placeholder}
                      value={split[field.key][m.id] ?? ''}
                      onChange={(event) => {
                        const value = event.target.value;
                        setSplit((s) => ({ ...s, [field.key]: { ...s[field.key], [m.id]: value } }));
                      }}
                      className="tabular w-full min-w-0 bg-transparent text-right outline-none placeholder:text-[13px]"
                    />
                    {field.suffix !== '₹' && (
                      <span className="text-ink-muted text-small">{field.suffix}</span>
                    )}
                  </span>
                )}
                <span className="tabular text-small w-20 shrink-0 text-right font-medium">
                  {included ? (share !== undefined ? formatPaise(share) : '–') : 'Not in'}
                </span>
              </li>
            );
          })}
        </ul>
        <SplitSummary
          state={split}
          ids={ids}
          total={total}
          error={splitError?.message}
          submitted={submitted}
        />
      </section>

      <Textarea
        label="Notes (optional)"
        rows={2}
        maxLength={500}
        value={notes}
        onChange={(event) => {
          setNotes(event.target.value);
        }}
      />

      <div className="bg-surface sticky bottom-0 -mx-5 -mb-5 border-t border-transparent px-5 pt-2 pb-5">
        <Button type="submit" size="lg" fullWidth loading={save.isPending}>
          {expense ? 'Save changes' : total !== null ? `Add ${formatPaise(total)} expense` : 'Add expense'}
        </Button>
      </div>
    </form>
  );
}

function SplitSummary({
  state,
  ids,
  total,
  error,
  submitted,
}: {
  state: SplitState;
  ids: string[];
  total: bigint | null;
  error: string | undefined;
  submitted: boolean;
}) {
  const included = ids.filter((id) => state.included.includes(id));
  let note: string | null = null;
  if (state.mode === 'percent') {
    const sum = included.reduce((acc, id) => acc + (Number(state.percents[id] ?? '') || 0), 0);
    note = `Percentages so far: ${String(Math.round(sum * 100) / 100)}% of 100%`;
  } else if (state.mode === 'exact' && total !== null) {
    let fixed = 0n;
    for (const id of included) {
      const parsed = parseRupees(state.exact[id] ?? '');
      if (parsed.ok) fixed += parsed.paise;
    }
    const blanks = included.filter((id) => (state.exact[id] ?? '').trim() === '').length;
    const left = total - fixed;
    note =
      left >= 0n
        ? `${formatPaise(fixed)} set, ${formatPaise(left)} left${blanks > 0 ? ` for ${String(blanks)} ${blanks === 1 ? 'person' : 'people'}` : ''}`
        : null;
  }
  return (
    <div className="flex flex-col gap-1" role="status">
      {note !== null && <p className="text-small text-ink-muted tabular">{note}</p>}
      {error !== undefined && (submitted || state.mode !== 'equal') && (
        <p className="text-small text-owe">{error}</p>
      )}
      {total === null && (
        <p className="text-small text-ink-muted">Enter the amount to see each person’s share.</p>
      )}
    </div>
  );
}
