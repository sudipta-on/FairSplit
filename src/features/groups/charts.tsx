import { useId, useState } from 'react';
import { HandCoins, PieChart } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Card } from '@/components/ui/Card';
import { cn } from '@/lib/cn';
import { formatPaise } from '@/lib/money';
import { dayLabel, ledgerRow, monthLabel, noActivity, type Dashboard } from './api';
import { SectionTitle } from './SectionTitle';

interface Slice {
  id: string;
  label: string;
  amount: bigint;
  color: string;
  /** A short line under the legend when the slice is picked. */
  detail: string;
}

const SLOTS = 7;
const slot = (i: number) => `var(--cat-${String((i % SLOTS) + 1)})`;
const pct = (part: bigint, whole: bigint) => (whole > 0n ? Number((part * 1000n) / whole) / 10 : 0);
const pctLabel = (value: number) => `${value >= 10 || value === 0 ? value.toFixed(0) : value.toFixed(1)}%`;

/**
 * The month's biggest expenses, each a slice; the rest fold into "Other". With a viewer (a member's
 * own dashboard) the detail says what they paid and their share, never who else paid.
 */
function expenseSlices(data: Dashboard, viewerId: string | undefined): Slice[] {
  const names = new Map(data.members.map((m) => [m.id, m.name]));
  const sorted = [...data.expenses].sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0));
  const top = sorted.length > SLOTS + 1 ? sorted.slice(0, SLOTS) : sorted.slice(0, SLOTS + 1);
  const rest = sorted.slice(top.length);
  // Colours follow the expense (by date), not its rank, so they don't jump when amounts change.
  const byDate = [...top].sort(
    (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
  );
  const colorOf = new Map(byDate.map((e, i) => [e.id, i < SLOTS ? slot(i) : 'var(--cat-other)']));
  const slices: Slice[] = top.map((e) => {
    const ways = `split ${String(e.shareCount)} ${e.shareCount === 1 ? 'way' : 'ways'}`;
    let detail: string;
    if (viewerId !== undefined) {
      const paid = e.payers.filter((p) => p.memberId === viewerId).reduce((sum, p) => sum + p.amount, 0n);
      const share = e.shares.find((sh) => sh.memberId === viewerId)?.amount;
      detail = [
        dayLabel(e.date),
        ways,
        share !== undefined ? `your share ${formatPaise(share)}` : 'you are not in it',
        ...(paid > 0n ? [`you paid ${formatPaise(paid)}`] : []),
      ].join(', ');
    } else {
      const payer =
        e.payers.length > 1
          ? `${String(e.payers.length)} people`
          : (names.get(e.payers[0]?.memberId ?? '') ?? 'someone');
      detail = `${dayLabel(e.date)}, paid by ${payer}, ${ways}`;
    }
    return {
      id: e.id,
      label: e.title,
      amount: e.amount,
      color: colorOf.get(e.id) ?? 'var(--cat-other)',
      detail,
    };
  });
  if (rest.length > 0)
    slices.push({
      id: 'other',
      label: `Other (${String(rest.length)})`,
      amount: rest.reduce((sum, e) => sum + e.amount, 0n),
      color: 'var(--cat-other)',
      detail: rest.map((e) => e.title).join(', '),
    });
  return slices;
}

const TAU = Math.PI * 2;
const point = (r: number, angle: number) =>
  `${(100 + r * Math.sin(angle)).toFixed(3)} ${(100 - r * Math.cos(angle)).toFixed(3)}`;

/** A ring segment from `a0` to `a1` (radians, clockwise from 12 o'clock). */
function arc(a0: number, a1: number, outer: number, inner: number) {
  if (a1 - a0 >= TAU - 1e-6) {
    return `M ${point(outer, 0)} A ${String(outer)} ${String(outer)} 0 1 1 ${point(outer, Math.PI)} A ${String(outer)} ${String(outer)} 0 1 1 ${point(outer, 0)} Z M ${point(inner, 0)} A ${String(inner)} ${String(inner)} 0 1 0 ${point(inner, Math.PI)} A ${String(inner)} ${String(inner)} 0 1 0 ${point(inner, 0)} Z`;
  }
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M ${point(outer, a0)} A ${String(outer)} ${String(outer)} 0 ${String(large)} 1 ${point(outer, a1)} L ${point(inner, a1)} A ${String(inner)} ${String(inner)} 0 ${String(large)} 0 ${point(inner, a0)} Z`;
}

/**
 * Where the month's money went, expense by expense, as a donut. Hover or tap a slice (or its row in
 * the legend) to see it in the middle; tap again to let go. Pass `viewerId` on a member's own
 * dashboard so the details speak to them and never name who paid.
 */
export function SpendingChart({ data, viewerId }: { data: Dashboard; viewerId?: string }) {
  const titleId = useId();
  const total = data.expenses.reduce((sum, e) => sum + e.amount, 0n);
  const count = data.expenses.length;

  return (
    <Card padding="lg" className="@container flex flex-col">
      <SectionTitle
        id={titleId}
        icon={<PieChart />}
        title="Spend Analyzer"
        note={`Where the money went in ${monthLabel(data.month)}${count > 0 ? `, ${String(count)} ${count === 1 ? 'expense' : 'expenses'}` : ''}`}
      />
      {count === 0 ? (
        <div className="text-ink-muted mt-6 flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center">
          <PieChart className="text-ink-subtle size-8" aria-hidden="true" />
          <p className="text-small">Nothing spent in {monthLabel(data.month)} yet.</p>
        </div>
      ) : (
        <Donut
          slices={expenseSlices(data, viewerId)}
          total={total}
          totalLabel="Spent"
          titleId={titleId}
          noun="Expense"
        />
      )}
    </Card>
  );
}

/** Start, end and middle angle of each slice, clockwise from 12 o'clock. */
function layoutArcs(slices: Slice[], whole: bigint) {
  const out: { s: Slice; a0: number; a1: number; mid: number }[] = [];
  let angle = 0;
  for (const s of slices) {
    const sweep = (Number((s.amount * 1_000_000n) / whole) / 1_000_000) * TAU;
    out.push({ s, a0: angle, a1: angle + sweep, mid: angle + sweep / 2 });
    angle += sweep;
  }
  return out;
}

function Donut({
  slices,
  total,
  totalLabel,
  titleId,
  noun,
}: {
  slices: Slice[];
  total: bigint;
  totalLabel: string;
  titleId: string;
  noun: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const [locked, setLocked] = useState<string | null>(null);
  const focusId = hover ?? locked;
  const focused = slices.find((s) => s.id === focusId) ?? null;
  const whole = slices.reduce((sum, s) => sum + s.amount, 0n) || 1n;

  const arcs = layoutArcs(slices, whole);
  const toggle = (id: string) => {
    setLocked((current) => (current === id ? null : id));
  };

  return (
    <div className="mt-4 grid items-center gap-5 @lg:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
      <div className="relative mx-auto aspect-square w-full max-w-[13rem]">
        <svg viewBox="0 0 200 200" className="size-full overflow-visible" aria-hidden="true">
          {arcs.map(({ s, a0, a1, mid }) => {
            const picked = focusId === s.id;
            const dx = picked && slices.length > 1 ? Math.sin(mid) * 5 : 0;
            const dy = picked && slices.length > 1 ? -Math.cos(mid) * 5 : 0;
            return (
              <path
                key={s.id}
                d={arc(a0, a1, 94, 62)}
                fill={s.color}
                stroke="var(--surface)"
                strokeWidth={2}
                strokeLinejoin="round"
                fillRule="evenodd"
                transform={`translate(${dx.toFixed(2)} ${dy.toFixed(2)})`}
                className={cn(
                  'cursor-pointer transition-[opacity,transform] duration-200 ease-[var(--ease-out-soft)]',
                  focusId !== null && !picked && 'opacity-30',
                )}
                onMouseEnter={() => {
                  setHover(s.id);
                }}
                onMouseLeave={() => {
                  setHover(null);
                }}
                onClick={() => {
                  toggle(s.id);
                }}
              />
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-[22%] flex flex-col items-center justify-center text-center">
          <span className="text-caption text-ink-muted line-clamp-2 max-w-full break-words">
            {focused ? focused.label : totalLabel}
          </span>
          <span className="font-display tabular text-[1.15rem] leading-tight font-semibold">
            {formatPaise(focused ? focused.amount : total)}
          </span>
          {focused && (
            <span className="text-caption text-ink-muted tabular">
              {pctLabel(pct(focused.amount, whole))}
            </span>
          )}
        </div>
      </div>

      <div className="min-w-0">
        <ul className="flex flex-col gap-0.5" aria-label={`${noun} breakdown`}>
          {slices.map((s) => {
            const picked = focusId === s.id;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  aria-pressed={locked === s.id}
                  onMouseEnter={() => {
                    setHover(s.id);
                  }}
                  onMouseLeave={() => {
                    setHover(null);
                  }}
                  onFocus={() => {
                    setHover(s.id);
                  }}
                  onBlur={() => {
                    setHover(null);
                  }}
                  onClick={() => {
                    toggle(s.id);
                  }}
                  className={cn(
                    'text-small rounded-control flex w-full items-center gap-2.5 px-2 py-1.5 text-left transition-colors',
                    picked ? 'bg-surface-sunken' : 'hover:bg-surface-sunken/60',
                    focusId !== null && !picked && 'text-ink-muted',
                  )}
                >
                  <span
                    className="size-3 shrink-0 rounded-[4px]"
                    style={{ background: s.color }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 truncate">{s.label}</span>
                  <span className="text-caption text-ink-muted tabular w-11 shrink-0 text-right">
                    {pctLabel(pct(s.amount, whole))}
                  </span>
                  <span className="tabular w-24 shrink-0 text-right font-medium">
                    {formatPaise(s.amount)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="text-caption text-ink-muted mt-2 min-h-8 px-2" aria-live="polite">
          {focused ? focused.detail : 'Tap a slice or a row to see it on its own.'}
        </p>
      </div>

      {/* A table ignores overflow, so the wrapper hides it: a bare sr-only table widens phones. */}
      <div className="sr-only">
        <table aria-labelledby={titleId}>
          <thead>
            <tr>
              <th scope="col">{noun}</th>
              <th scope="col">Amount</th>
              <th scope="col">Part of the month</th>
            </tr>
          </thead>
          <tbody>
            {slices.map((s) => (
              <tr key={s.id}>
                <th scope="row">{s.label}</th>
                <td>{formatPaise(s.amount)}</td>
                <td>{pctLabel(pct(s.amount, whole))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Who still has to pay, and how much: one bar per member with something due, labelled directly. */
export function DuesChart({ data }: { data: Dashboard }) {
  const rows = data.members
    .filter((m) => m.status !== 'inactive')
    .map((m) => ({ member: m, row: ledgerRow(m.id, data.activity.get(m.id) ?? noActivity) }));
  const owing = rows
    .filter((r) => r.row.due > 0n)
    .sort((a, b) => (b.row.due > a.row.due ? 1 : b.row.due < a.row.due ? -1 : 0));
  const settled = rows.filter((r) => r.row.closing === 0n);
  const refunds = rows.filter((r) => r.row.closing > 0n);
  const max = owing[0]?.row.due ?? 0n;
  const total = owing.reduce((sum, r) => sum + r.row.due, 0n);

  return (
    <Card padding="lg">
      <SectionTitle
        icon={<HandCoins />}
        title="Collection Tracker"
        note="Who still has to pay, and who the group pays back"
        aside={
          <span className="text-small text-ink-muted">
            {owing.length} of {rows.length} owe
          </span>
        }
      />
      <p
        className={cn(
          'font-display tabular mt-4 text-[1.6rem] leading-tight font-semibold',
          total > 0n && 'text-owe',
        )}
      >
        {formatPaise(total)}
      </p>
      <p className="text-small text-ink-muted">
        {owing.length === 0 ? 'Everyone has paid' : 'still due, including earlier months'}
      </p>
      {owing.length > 0 && (
        <ul className="mt-4 flex flex-col gap-3">
          {owing.map(({ member, row }) => {
            const pct = max > 0n ? Number((row.due * 1000n) / max) / 10 : 0;
            return (
              <li key={member.id}>
                <div className="text-small flex items-center gap-2">
                  <Avatar name={member.name} avatarId={member.avatarId} size="xs" />
                  <span className="min-w-0 flex-1 truncate">
                    {member.id === data.me.memberId ? 'You' : member.name}
                  </span>
                  <span className="tabular font-medium">{formatPaise(row.due)}</span>
                </div>
                <div className="bg-surface-sunken mt-1.5 h-2 overflow-hidden rounded-full" aria-hidden="true">
                  <div
                    className="bg-owe h-full rounded-full"
                    style={{ width: `${String(Math.max(pct, 3))}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {refunds.length > 0 && (
        <div className="border-line mt-5 border-t pt-4">
          <p className="text-small font-medium">To pay back</p>
          <ul className="mt-2 flex flex-col gap-2">
            {refunds.map((r) => (
              <li key={r.member.id} className="text-small flex items-center gap-2">
                <Avatar name={r.member.name} avatarId={r.member.avatarId} size="xs" />
                <span className="min-w-0 flex-1 truncate">
                  {r.member.id === data.me.memberId ? 'You' : r.member.name}
                </span>
                <span className="text-receive tabular font-medium">{formatPaise(r.row.closing)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {settled.length > 0 && (
        <p className="text-caption text-ink-muted mt-2">
          Settled: {settled.map((r) => (r.member.id === data.me.memberId ? 'you' : r.member.name)).join(', ')}
        </p>
      )}
    </Card>
  );
}
