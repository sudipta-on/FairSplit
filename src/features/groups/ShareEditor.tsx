import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Minus, Pencil, Plus, RotateCcw } from 'lucide-react';
import { parseRupees } from '@shared/money.ts';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import { formatPaise } from '@/lib/money';
import { dayLabel, groupKeys, saveExpense, type Dashboard, type Expense, type Member } from './api';
import { paiseToInput, splitFromEntries, type SplitEntry } from './split';

type Kind = 'ratio' | 'fixed' | 'out';

interface Row {
  kind: Kind;
  /** Rupees as typed, for a fixed amount. */
  amount: string;
  /** The ratio as typed, kept while the row is fixed or out so switching back restores it. */
  weight: string;
}

/** 1.25 → "1.25", 2 → "2": ratios as people type them. */
const ratioText = (n: number) => String(Math.round(n * 100) / 100);

/**
 * The split of one expense, every member in one list: give anyone a fixed amount, change anyone's
 * ratio, or leave them out, all before saving. Fixed amounts come off the total first; the rest
 * is shared by the ratios. The preview uses the same engine as the server, which recomputes it.
 */
export function ShareEditor({
  target,
  dashboard,
  onClose,
  onEditExpense,
}: {
  target: { expense: Expense; member: Member } | null;
  dashboard: Dashboard;
  onClose: () => void;
  onEditExpense: (expense: Expense) => void;
}) {
  return (
    <Sheet
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={target ? `Split of ${target.expense.title}` : 'Split'}
      {...(target
        ? {
            description: `${dayLabel(target.expense.date)}, ${formatPaise(target.expense.amount)}. Fix an amount for anyone and set the others' ratios together.`,
          }
        : {})}
    >
      {target && (
        <SplitForm
          key={`${target.expense.id}-${target.member.id}-${String(target.expense.version)}`}
          expense={target.expense}
          focusId={target.member.id}
          dashboard={dashboard}
          onDone={onClose}
          onEditExpense={() => {
            onClose();
            onEditExpense(target.expense);
          }}
        />
      )}
    </Sheet>
  );
}

function startingRows(expense: Expense, members: Member[]): Map<string, Row> {
  const rows = new Map<string, Row>();
  for (const m of members) {
    const line = expense.shares.find((s) => s.memberId === m.id);
    rows.set(m.id, {
      kind: !line ? 'out' : line.kind === 'fixed' ? 'fixed' : 'ratio',
      amount: line ? paiseToInput(line.amount) : '',
      weight: line?.kind === 'weighted' && line.weight !== null ? line.weight : m.defaultShare || '1',
    });
  }
  return rows;
}

function parseAmount(text: string): bigint | undefined {
  const t = text.trim();
  if (t === '') return undefined;
  if (/^0+(\.0+)?$/.test(t)) return 0n;
  const p = parseRupees(t);
  return p.ok ? p.paise : undefined;
}

function SplitForm({
  expense,
  focusId,
  dashboard,
  onDone,
  onEditExpense,
}: {
  expense: Expense;
  focusId: string;
  dashboard: Dashboard;
  onDone: () => void;
  onEditExpense: () => void;
}) {
  const queryClient = useQueryClient();
  // Everyone active, plus anyone already in this expense; the tapped person first.
  const members = dashboard.members
    .filter((m) => m.status !== 'inactive' || expense.shares.some((s) => s.memberId === m.id))
    .sort((a, b) => (a.id === focusId ? -1 : b.id === focusId ? 1 : 0));
  const order = dashboard.members.map((m) => m.id);
  const [initial] = useState(() => startingRows(expense, members));
  const [rows, setRows] = useState(initial);

  const update = (id: string, patch: Partial<Row>) => {
    setRows((prev) => {
      const next = new Map(prev);
      const row = next.get(id);
      if (row) next.set(id, { ...row, ...patch });
      return next;
    });
  };

  const badAmount = members.find((m) => {
    const r = rows.get(m.id);
    return r?.kind === 'fixed' && parseAmount(r.amount) === undefined;
  });
  const entries: SplitEntry[] = members.map((m): SplitEntry => {
    const r = rows.get(m.id);
    if (!r || r.kind === 'out') return { memberId: m.id, kind: 'out' };
    if (r.kind === 'fixed')
      return { memberId: m.id, kind: 'fixed', amountPaise: parseAmount(r.amount) ?? 0n };
    return { memberId: m.id, kind: 'ratio', weight: r.weight };
  });
  const preview = badAmount ? null : splitFromEntries(expense.amount, entries, order);
  const problem = badAmount
    ? `Enter ${badAmount.name}'s amount, like 250 or 249.50.`
    : preview && !preview.ok
      ? preview.message
      : undefined;

  const fixedTotal = entries.reduce((sum, e) => sum + (e.kind === 'fixed' ? e.amountPaise : 0n), 0n);
  const rest = expense.amount - fixedTotal;
  const ratioCount = entries.filter((e) => e.kind === 'ratio').length;
  const fixedPct =
    expense.amount > 0n ? Math.min(100, Number((fixedTotal * 1000n) / expense.amount) / 10) : 0;
  const after = preview?.ok ? new Map(preview.lines.map((l) => [l.memberId, l.amountPaise])) : null;
  const before = new Map(expense.shares.map((s) => [s.memberId, s.amount]));
  const dirty = members.some((m) => {
    const a = rows.get(m.id);
    const b = initial.get(m.id);
    return (
      a?.kind !== b?.kind ||
      (a?.kind === 'fixed' && a.amount.trim() !== b?.amount.trim()) ||
      (a?.kind === 'ratio' && Number(a.weight) !== Number(b?.weight))
    );
  });

  const save = useMutation({
    mutationFn: async () => {
      if (!preview?.ok) throw new Error(problem ?? 'Check the split.');
      return saveExpense({
        groupId: dashboard.group.id,
        expenseId: expense.id,
        expectedVersion: expense.version,
        title: expense.title,
        category: expense.category,
        notes: expense.notes ?? '',
        amount: expense.amount,
        date: expense.date,
        split: preview.server,
        payers: expense.payers.map((p) => ({ member_id: p.memberId, amount_paise: p.amount.toString() })),
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: groupKeys.all });
      await queryClient.invalidateQueries({ queryKey: ['bill'] });
      await queryClient.invalidateQueries({ queryKey: ['bill-run'] });
      toast('Split saved', 'success', `${expense.title} is shared the new way.`);
      onDone();
    },
    onError: (e) => {
      toast("Split wasn't saved", 'error', e.message);
    },
  });

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (problem === undefined && preview?.ok) save.mutate();
      }}
    >
      {/* Where the total goes: fixed amounts first, the rest by ratio. */}
      <div className="bg-surface-sunken rounded-card p-3.5">
        <div className="grid grid-cols-3 gap-2 text-center">
          <Figure label="Total" value={formatPaise(expense.amount)} />
          <Figure
            label="Fixed"
            value={formatPaise(fixedTotal)}
            tone={fixedTotal > expense.amount ? 'text-owe' : 'text-accent'}
          />
          <Figure
            label={`By ratio${ratioCount > 0 ? ` (${String(ratioCount)})` : ''}`}
            value={formatPaise(rest > 0n ? rest : 0n)}
          />
        </div>
        <div className="bg-line mt-3 flex h-2 overflow-hidden rounded-full" aria-hidden="true">
          <div
            className="bg-accent h-full transition-[width] duration-300"
            style={{ width: `${String(fixedPct)}%` }}
          />
          <div className="bg-chart-1/45 h-full flex-1" />
        </div>
      </div>

      <ul className="border-line divide-line rounded-card divide-y border">
        {members.map((m) => {
          const r = rows.get(m.id);
          if (!r) return null;
          const old = before.get(m.id) ?? 0n;
          const now = after?.get(m.id) ?? 0n;
          const changed = after !== null && now !== old;
          return (
            <li
              key={m.id}
              className={cn('flex flex-col gap-2.5 px-3 py-3', m.id === focusId && 'bg-accent-soft/35')}
            >
              <div className="flex items-center gap-2.5">
                <Avatar name={m.name} avatarId={m.avatarId} size="sm" />
                <span className="min-w-0 flex-1 truncate font-medium">
                  {m.id === dashboard.me.memberId ? `${m.name} (you)` : m.name}
                </span>
                {changed && (
                  <span className="text-caption text-ink-subtle tabular line-through">
                    {formatPaise(old)}
                  </span>
                )}
                <span
                  className={cn(
                    'tabular w-24 text-right font-semibold',
                    r.kind === 'out' && 'text-ink-subtle font-normal',
                    changed && 'text-accent',
                  )}
                >
                  {r.kind === 'out' ? 'Out' : after ? formatPaise(now) : '–'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-[2.625rem]">
                <KindToggle
                  name={m.name}
                  value={r.kind}
                  onChange={(kind) => {
                    update(m.id, {
                      kind,
                      // Switching to a fixed amount starts from what they pay now.
                      ...(kind === 'fixed' && r.amount.trim() === ''
                        ? { amount: paiseToInput(after?.get(m.id) ?? old) }
                        : {}),
                    });
                  }}
                />
                {r.kind === 'ratio' && (
                  <RatioStepper
                    name={m.name}
                    value={r.weight}
                    onChange={(weight) => {
                      update(m.id, { weight });
                    }}
                  />
                )}
                {r.kind === 'fixed' && (
                  <label className="border-line bg-surface focus-within:border-accent focus-within:ring-accent/25 rounded-control flex h-9 w-32 items-center border px-2.5 focus-within:ring-2">
                    <span className="text-ink-muted text-small mr-1">₹</span>
                    <input
                      aria-label={`${m.name}'s fixed amount`}
                      inputMode="decimal"
                      autoComplete="off"
                      className="tabular w-full bg-transparent text-right font-medium outline-none"
                      value={r.amount}
                      onChange={(event) => {
                        update(m.id, { amount: event.target.value });
                      }}
                    />
                  </label>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <p
        className={cn('text-small', problem ? 'text-owe' : 'text-ink-muted')}
        role={problem ? 'alert' : undefined}
      >
        {problem ??
          'Ratio 1 is an equal part and 2 is twice that. Fixed amounts stay exactly as typed; the rest is split by ratio.'}
      </p>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={save.isPending} disabled={problem !== undefined || !dirty}>
          Save split
        </Button>
        {dirty && (
          <Button
            type="button"
            variant="secondary"
            leadingIcon={<RotateCcw className="size-4" />}
            onClick={() => {
              setRows(initial);
            }}
          >
            Reset
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          leadingIcon={<Pencil className="size-4" />}
          onClick={onEditExpense}
        >
          Edit whole expense
        </Button>
      </div>
    </form>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <p className="text-caption text-ink-muted">{label}</p>
      <p className={cn('tabular font-display font-semibold', tone)}>{value}</p>
    </div>
  );
}

function KindToggle({
  name,
  value,
  onChange,
}: {
  name: string;
  value: Kind;
  onChange: (kind: Kind) => void;
}) {
  const options: { value: Kind; label: string }[] = [
    { value: 'ratio', label: 'Ratio' },
    { value: 'fixed', label: 'Fixed ₹' },
    { value: 'out', label: 'Out' },
  ];
  return (
    <div
      role="group"
      aria-label={`How ${name} shares`}
      className="bg-surface-sunken rounded-control inline-flex p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => {
            onChange(o.value);
          }}
          className={cn(
            'text-caption h-8 rounded-[calc(var(--radius-control)-2px)] px-2.5 font-medium transition-colors',
            value === o.value ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function RatioStepper({
  name,
  value,
  onChange,
}: {
  name: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const n = Number(value);
  const ok = Number.isFinite(n) && n > 0;
  const step = (delta: number) => {
    const next = (ok ? n : 1) + delta;
    if (next > 0) onChange(ratioText(next));
  };
  return (
    <div className="border-line bg-surface rounded-control inline-flex h-9 items-center border">
      <button
        type="button"
        aria-label={`Lower ${name}'s ratio`}
        className="text-ink-muted hover:text-ink grid h-full w-8 place-items-center disabled:opacity-40"
        disabled={!ok || n <= 0.5}
        onClick={() => {
          step(-0.5);
        }}
      >
        <Minus className="size-3.5" />
      </button>
      <span className="text-ink-subtle text-caption">×</span>
      <input
        aria-label={`${name}'s ratio`}
        inputMode="decimal"
        className={cn('tabular w-10 bg-transparent text-center font-medium outline-none', !ok && 'text-owe')}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <button
        type="button"
        aria-label={`Raise ${name}'s ratio`}
        className="text-ink-muted hover:text-ink grid h-full w-8 place-items-center"
        onClick={() => {
          step(0.5);
        }}
      >
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}
