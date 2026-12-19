import { useCallback, useMemo, useReducer, useState, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router';
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  HandCoins,
  LayoutDashboard,
  Plus,
  ReceiptText,
  ScrollText,
  Trash2,
  UserPlus,
  UsersRound,
  Wallet,
} from 'lucide-react';
import { parseRupees } from '@shared/money.ts';
import { AppShell, type NavItem } from '@/components/layout/AppShell';
import { ThemeSwitcher } from '@/components/layout/ThemeSwitcher';
import { Amount } from '@/components/ui/Amount';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import { formatPaise } from '@/lib/money';
import { dayLabel, type Expense } from '@/features/groups/api';
import { DuesChart, SpendingChart } from '@/features/groups/charts';
import { ExpenseList } from '@/features/groups/ExpenseList';
import { SectionTitle } from '@/features/groups/SectionTitle';
import { PersonStepper } from '@/features/groups/BillSheet';
import { BillWorkspace } from '@/features/bills/BillWorkspace';
import { demoGroupName, youId } from './demoData';
import {
  DemoContext,
  balancesOf,
  demoBill,
  demoReducer,
  equalLines,
  initialDemoState,
  toDashboard,
  transfersOf,
  useDemo,
  type DemoContextValue,
} from './demoState';

const nav: readonly NavItem[] = [
  { to: '/demo', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/demo/expenses', label: 'Expenses', icon: ReceiptText },
  { to: '/demo/members', label: 'Members', icon: UsersRound },
  { to: '/demo/payments', label: 'Payments', icon: Wallet },
];

function SampleNotice() {
  return (
    <div className="bg-pending-soft text-pending text-small flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 md:px-8">
      <p>You&apos;re viewing a sample group. Nothing here is saved.</p>
      <Link to="/" className="inline-flex items-center gap-1 font-medium underline underline-offset-4">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to FairSplit
      </Link>
    </div>
  );
}

export function DemoPage() {
  const [state, dispatch] = useReducer(demoReducer, undefined, initialDemoState);
  const [adding, setAdding] = useState(false);
  const openAddExpense = useCallback(() => {
    setAdding(true);
  }, []);
  const value = useMemo<DemoContextValue>(() => {
    const names = new Map(state.members.map((m) => [m.id, m.name]));
    return {
      state,
      dispatch,
      dashboard: toDashboard(state),
      nameOf: (id, position = 'subject') =>
        id === youId ? (position === 'object' ? 'you' : 'You') : (names.get(id) ?? 'Someone'),
      openAddExpense,
    };
  }, [state, openAddExpense]);

  return (
    <DemoContext.Provider value={value}>
      <AppShell
        title={demoGroupName}
        subtitle="Sample group, moderator view"
        nav={nav}
        primaryAction={{ label: 'Add expense', icon: Plus, onClick: openAddExpense }}
        railFooter={<ThemeSwitcher compact className="w-full" />}
      >
        <SampleNotice />
        <Routes>
          <Route index element={<DemoDashboard />} />
          <Route path="expenses" element={<DemoExpenses />} />
          <Route path="members" element={<DemoMembers />} />
          <Route path="payments" element={<DemoPayments />} />
          <Route path="settle" element={<Navigate to="/demo/payments" replace />} />
          <Route path="*" element={<Navigate to="/demo" replace />} />
        </Routes>
        <AddExpenseSheet open={adding} onOpenChange={setAdding} />
      </AppShell>
    </DemoContext.Provider>
  );
}

/* ------------------------------------------------------------------ layout */

function DemoHeader({ title, note, actions }: { title: string; note: string; actions?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 pt-6 pb-5 md:flex-row md:items-end md:justify-between md:px-8 md:pt-8">
      <div className="min-w-0">
        <p className="text-small text-ink-muted flex items-center gap-2">
          <span className="tabular">DEMO42</span>
          <Badge tone="accent">Moderator</Badge>
        </p>
        <h1 className="font-display text-headline mt-1 truncate font-semibold">{title}</h1>
        <p className="text-small text-ink-muted mt-0.5">{note}</p>
      </div>
      {actions !== undefined && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

function DemoBody({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 md:px-8">{children}</div>;
}

function Tile({ label, value, note, tone }: { label: string; value: string; note: string; tone?: string }) {
  return (
    <Card padding="none" className="p-4">
      <p className="text-small text-ink-muted">{label}</p>
      <p className={cn('font-display tabular mt-1 truncate text-[1.2rem] leading-tight font-semibold', tone)}>
        {value}
      </p>
      <p className="text-caption text-ink-muted mt-0.5 truncate">{note}</p>
    </Card>
  );
}

function AddExpenseButton({ label = 'Add expense' }: { label?: string }) {
  const { openAddExpense } = useDemo();
  return (
    <Button leadingIcon={<Plus className="size-4" />} onClick={openAddExpense}>
      {label}
    </Button>
  );
}

/* --------------------------------------------------------------- dashboard */

function DemoDashboard() {
  const { state, dashboard, nameOf } = useDemo();
  const [viewing, setViewing] = useState<Expense | null>(null);
  const balances = balancesOf(state);
  const transfers = transfersOf(state);
  const spent = state.expenses.reduce((sum, e) => sum + e.amount, 0n);
  const toCollect = [...balances.values()].reduce((sum, b) => (b > 0n ? sum + b : sum), 0n);
  const payments = state.payments.filter((p) => !p.voided);
  const owing = [...balances.values()].filter((b) => b < 0n).length;

  return (
    <>
      <DemoHeader
        title={demoGroupName}
        note="December 2026"
        actions={
          <>
            <div className="hidden md:block">
              <AddExpenseButton />
            </div>
            <Link
              to="/demo/members"
              className="text-small border-line-strong hover:bg-surface-sunken inline-flex h-10 items-center gap-2 rounded-full border px-4 font-medium"
            >
              <UserPlus className="size-4" aria-hidden="true" />
              Members
            </Link>
          </>
        }
      />
      <DemoBody>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile
            label="Spent this month"
            value={formatPaise(spent)}
            note={plural(state.expenses.length, 'expense')}
          />
          <Tile
            label="Still to collect"
            value={formatPaise(toCollect)}
            note={owing === 0 ? 'Everyone is settled' : `${plural(owing, 'person', 'people')} to pay`}
            {...(toCollect > 0n ? { tone: 'text-owe' } : { tone: 'text-receive' })}
          />
          <Tile
            label="Payments"
            value={String(payments.length)}
            note={`${formatPaise(payments.reduce((sum, p) => sum + p.amount, 0n))} recorded`}
          />
          <Tile label="Members" value={String(state.members.length)} note="1 moderator" />
        </div>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-[1.35fr_1fr] [&>*]:min-w-0">
          <SpendingChart data={dashboard} />
          <DuesChart data={dashboard} />
        </div>
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1.35fr_1fr] [&>*]:min-w-0">
          <ExpenseList
            data={dashboard}
            title="This month's expenses"
            onOpen={setViewing}
            onEdit={undefined}
            emptyAction={<AddExpenseButton label="Add the first expense" />}
          />
          <Card padding="none" className="self-start">
            <div className="px-4 pt-4 pb-3 md:px-5">
              <SectionTitle
                icon={<HandCoins />}
                title="Settle up"
                note={
                  transfers.length === 0 ? 'Everyone is at ₹0' : 'The fewest payments that clear the month'
                }
              />
            </div>
            {transfers.length > 0 && (
              <ul className="divide-line divide-y">
                {transfers.slice(0, 4).map((t) => (
                  <li
                    key={`${t.fromMemberId}-${t.toMemberId}`}
                    className="flex items-center gap-3 px-4 py-3 md:px-5"
                  >
                    <TransferText
                      from={nameOf(t.fromMemberId)}
                      to={nameOf(t.toMemberId, 'object')}
                      you={t.fromMemberId === youId}
                    />
                    <Amount paise={t.amountPaise} className="font-medium" />
                  </li>
                ))}
              </ul>
            )}
            <div className="px-4 py-3 md:px-5">
              <Link
                to="/demo/payments"
                className="text-small text-accent inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline"
              >
                Record payments
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          </Card>
        </div>
      </DemoBody>
      <ExpenseDetail
        expense={viewing}
        onClose={() => {
          setViewing(null);
        }}
      />
    </>
  );
}

function TransferText({ from, to, you }: { from: string; to: string; you: boolean }) {
  return (
    <p className="min-w-0 flex-1">
      <span className="font-medium">{from}</span>
      <span className="text-ink-muted"> {you ? 'pay' : 'pays'} </span>
      <span className="font-medium">{to}</span>
    </p>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${String(n)} ${n === 1 ? one : many}`;

/* ---------------------------------------------------------------- expenses */

function DemoExpenses() {
  const { state, dashboard } = useDemo();
  const [viewing, setViewing] = useState<Expense | null>(null);
  return (
    <>
      <DemoHeader
        title="Expenses"
        note={`${plural(state.expenses.length, 'expense')} in December 2026`}
        actions={
          <div className="hidden md:block">
            <AddExpenseButton />
          </div>
        }
      />
      <DemoBody>
        <div className="max-w-3xl">
          <ExpenseList
            data={dashboard}
            title="All expenses"
            onOpen={setViewing}
            onEdit={undefined}
            emptyAction={<AddExpenseButton label="Add the first expense" />}
          />
        </div>
      </DemoBody>
      <ExpenseDetail
        expense={viewing}
        onClose={() => {
          setViewing(null);
        }}
      />
    </>
  );
}

function ExpenseDetail({ expense, onClose }: { expense: Expense | null; onClose: () => void }) {
  const { dispatch, nameOf } = useDemo();
  const [confirming, setConfirming] = useState(false);
  const close = () => {
    setConfirming(false);
    onClose();
  };
  const payer = expense?.payers[0];
  return (
    <Sheet
      open={expense !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={expense?.title ?? 'Expense'}
      {...(expense ? { description: `${formatPaise(expense.amount)} on ${dayLabel(expense.date)}` } : {})}
      footer={
        expense &&
        (confirming ? (
          <div className="flex gap-2">
            <Button
              variant="secondary"
              fullWidth
              onClick={() => {
                setConfirming(false);
              }}
            >
              Keep it
            </Button>
            <Button
              variant="danger"
              fullWidth
              onClick={() => {
                dispatch({ type: 'deleteExpense', id: expense.id });
                toast('Expense deleted');
                close();
              }}
            >
              Delete it
            </Button>
          </div>
        ) : (
          <Button
            variant="secondary"
            fullWidth
            leadingIcon={<Trash2 className="size-4" />}
            onClick={() => {
              setConfirming(true);
            }}
          >
            Delete expense
          </Button>
        ))
      }
    >
      {expense && (
        <div className="flex flex-col gap-4">
          {payer && (
            <p className="text-small">
              <span className="font-medium">{nameOf(payer.memberId)}</span>{' '}
              <span className="text-ink-muted">paid</span>{' '}
              <Amount paise={payer.amount} className="font-medium" />
            </p>
          )}
          <Card tone="sunken" padding="md">
            <p className="text-small text-ink-muted mb-2">
              Split equally between {plural(expense.shares.length, 'person', 'people')}
            </p>
            <dl className="flex flex-col gap-1.5">
              {expense.shares.map((s) => (
                <div key={s.memberId} className="flex justify-between gap-4">
                  <dt>{nameOf(s.memberId)}</dt>
                  <dd>
                    <Amount paise={s.amount} />
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
          {confirming && (
            <p className="text-small text-owe" role="alert">
              Delete this expense? Everyone&apos;s balance will change.
            </p>
          )}
        </div>
      )}
    </Sheet>
  );
}

function amountError(text: string): string | undefined {
  if (text.trim() === '') return undefined;
  const parsed = parseRupees(text);
  if (parsed.ok) return parsed.paise > 0n ? undefined : 'Enter an amount above ₹0.';
  if (parsed.reason === 'too_many_decimals') return 'Use at most two digits after the decimal point.';
  if (parsed.reason === 'too_large') return 'Amounts go up to ₹10,00,000.';
  return 'Enter an amount like 1,277.90.';
}

function AddExpenseSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { state, dispatch, nameOf } = useDemo();
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('2026-12-19');
  const [payerId, setPayerId] = useState(youId);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [tried, setTried] = useState(false);

  const included = state.members.map((m) => m.id).filter((id) => !excluded.includes(id));
  const parsed = parseRupees(amount);
  const paise = parsed.ok ? parsed.paise : 0n;
  const lines = equalLines(state, paise, included);
  const errAmount = amountError(amount) ?? (tried && amount.trim() === '' ? 'Enter the amount.' : undefined);
  const errTitle = tried && title.trim() === '' ? 'Say what it was for.' : undefined;
  const errDate = date < '2026-12-01' || date > '2026-12-31' ? 'Pick a day in December 2026.' : undefined;

  const reset = () => {
    setTitle('');
    setAmount('');
    setDate('2026-12-19');
    setPayerId(youId);
    setExcluded([]);
    setTried(false);
  };
  const submit = () => {
    setTried(true);
    if (title.trim() === '' || !lines || errDate !== undefined || errAmount !== undefined) return;
    dispatch({ type: 'addExpense', title: title.trim(), date, amount: paise, payerId, memberIds: included });
    toast(
      'Expense added',
      'success',
      `${formatPaise(paise)} split between ${plural(included.length, 'person', 'people')}.`,
    );
    reset();
    onOpenChange(false);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Add expense"
      description="Split equally to the paisa. The shares always add up to the total."
      footer={
        <Button fullWidth size="lg" type="submit" form="demo-add-expense">
          Add expense
        </Button>
      }
    >
      <form
        id="demo-add-expense"
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Input
          label="What was it for?"
          placeholder="Groceries, electricity, Wi-Fi"
          value={title}
          maxLength={80}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
          error={errTitle}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Amount"
            leading="₹"
            inputMode="decimal"
            placeholder="0.00"
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value);
            }}
            error={errAmount}
          />
          <Input
            label="Date"
            type="date"
            min="2026-12-01"
            max="2026-12-31"
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
            }}
            error={errDate}
          />
        </div>
        <Select
          label="Paid by"
          value={payerId}
          onChange={(event) => {
            setPayerId(event.target.value);
          }}
          options={state.members.map((m) => ({ value: m.id, label: nameOf(m.id) }))}
        />
        <fieldset>
          <legend className="text-small mb-2 font-medium">Split between</legend>
          <div className="flex flex-wrap gap-2">
            {state.members.map((member) => {
              const checked = !excluded.includes(member.id);
              return (
                <label
                  key={member.id}
                  className={cn(
                    'text-small flex h-10 cursor-pointer items-center gap-2 rounded-full border px-3.5 font-medium transition-colors',
                    checked
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line-strong text-ink-muted',
                    'has-[:focus-visible]:outline-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2',
                  )}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={checked}
                    onChange={() => {
                      setExcluded((current) =>
                        checked ? [...current, member.id] : current.filter((id) => id !== member.id),
                      );
                    }}
                  />
                  {nameOf(member.id)}
                </label>
              );
            })}
          </div>
        </fieldset>
        <Card tone="sunken" padding="md" aria-live="polite">
          {lines ? (
            <dl className="flex flex-col gap-1.5" aria-label="Shares">
              {lines.map((line) => (
                <div key={line.memberId} className="flex justify-between gap-4">
                  <dt>{nameOf(line.memberId)}</dt>
                  <dd>
                    <Amount paise={line.amountPaise} />
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-small text-ink-muted">
              {included.length === 0 ? 'Choose at least one person.' : 'Enter an amount to see the shares.'}
            </p>
          )}
        </Card>
      </form>
    </Sheet>
  );
}

/* ----------------------------------------------------------------- members */

function DemoMembers() {
  const { state, dashboard, nameOf } = useDemo();
  const [adding, setAdding] = useState(false);
  const [billFor, setBillFor] = useState<string | null>(null);
  const balances = balancesOf(state);
  return (
    <>
      <DemoHeader
        title="Members"
        note={`${plural(state.members.length, 'person', 'people')} in this group`}
        actions={
          <Button
            leadingIcon={<UserPlus className="size-4" />}
            onClick={() => {
              setAdding(true);
            }}
          >
            Add member
          </Button>
        }
      />
      <DemoBody>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {state.members.map((m) => {
            const activity = dashboard.activity.get(m.id);
            const balance = balances.get(m.id) ?? 0n;
            return (
              <li key={m.id}>
                <Card padding="none" className="flex flex-col gap-4 p-4">
                  <div className="flex items-center gap-3">
                    <Avatar name={m.name} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{nameOf(m.id)}</p>
                      <p className="text-caption text-ink-muted">
                        {m.role === 'moderator' ? 'Moderator' : 'Member'}
                      </p>
                    </div>
                    {balance === 0n ? (
                      <Badge tone="receive">Settled</Badge>
                    ) : balance > 0n ? (
                      <Badge tone="receive">Gets back</Badge>
                    ) : (
                      <Badge tone="owe">Owes</Badge>
                    )}
                  </div>
                  <dl className="grid grid-cols-3 gap-2 text-center">
                    <Figure label="Paid" paise={activity?.paid ?? 0n} />
                    <Figure label="Share" paise={activity?.share ?? 0n} />
                    <Figure
                      label="Balance"
                      paise={balance < 0n ? -balance : balance}
                      tone={balance > 0n ? 'text-receive' : balance < 0n ? 'text-owe' : undefined}
                    />
                  </dl>
                  <Button
                    variant="secondary"
                    size="sm"
                    leadingIcon={<ScrollText className="size-4" />}
                    aria-label={`View bill for ${m.name}`}
                    onClick={() => {
                      setBillFor(m.id);
                    }}
                  >
                    View bill
                  </Button>
                </Card>
              </li>
            );
          })}
        </ul>
      </DemoBody>
      <AddMemberSheet open={adding} onOpenChange={setAdding} />
      <DemoBillSheet
        memberId={billFor}
        onChange={setBillFor}
        onClose={() => {
          setBillFor(null);
        }}
      />
    </>
  );
}

/**
 * A member's bill in the sample group: the same statement, Pay now and sharing as a real bill,
 * worked out from what's in memory, so adding an expense or recording a payment changes it.
 * Pay now explains instead of opening a UPI app; the link shared is the sample group's page.
 */
function DemoBillSheet({
  memberId,
  onChange,
  onClose,
}: {
  memberId: string | null;
  onChange: (memberId: string) => void;
  onClose: () => void;
}) {
  const { state, dashboard } = useDemo();
  const [generatedAt] = useState(() => new Date().toISOString());
  const bill = memberId !== null ? demoBill(state, memberId, generatedAt) : null;
  return (
    <Sheet
      open={memberId !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Bill"
      {...(bill ? { description: `${bill.memberName}, December 2026` } : {})}
    >
      {bill && memberId !== null && (
        <div className="flex flex-col gap-4">
          <PersonStepper
            people={dashboard.members}
            currentId={memberId}
            onChange={(m) => {
              onChange(m.id);
            }}
          />
          <BillWorkspace
            bill={bill}
            pay="sample"
            getLink={() => Promise.resolve(`${window.location.origin}/demo`)}
            linkNote="In the sample group, the link opens this sample. A real bill gets its own link that works for 60 days."
          />
        </div>
      )}
    </Sheet>
  );
}

function Figure({ label, paise, tone }: { label: string; paise: bigint; tone?: string | undefined }) {
  return (
    <div className="bg-surface-sunken rounded-xl px-2 py-2">
      <dt className="text-caption text-ink-muted">{label}</dt>
      <dd className={cn('text-small tabular mt-0.5 font-semibold', tone)}>{formatPaise(paise)}</dd>
    </div>
  );
}

function AddMemberSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { state, dispatch } = useDemo();
  const [name, setName] = useState('');
  const [tried, setTried] = useState(false);
  const clean = name.trim().replace(/\s+/g, ' ');
  const taken = state.members.some((m) => m.name.toLowerCase() === clean.toLowerCase());
  const error = !tried
    ? undefined
    : clean === ''
      ? 'Enter a name.'
      : taken
        ? 'Someone in the group already has that name.'
        : undefined;
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Add member"
      description="New members join the next expense you split with them."
      footer={
        <Button fullWidth size="lg" type="submit" form="demo-add-member">
          Add member
        </Button>
      }
    >
      <form
        id="demo-add-member"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (clean === '' || taken) return;
          dispatch({ type: 'addMember', name: clean });
          toast('Member added', 'success', `${clean} is in the group.`);
          setName('');
          setTried(false);
          onOpenChange(false);
        }}
      >
        <Input
          label="Name"
          placeholder="Flatmate 4"
          maxLength={40}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          error={error}
        />
      </form>
    </Sheet>
  );
}

/* ---------------------------------------------------------------- payments */

function DemoPayments() {
  const { state, dispatch, nameOf } = useDemo();
  const transfers = transfersOf(state);
  const recorded = state.payments;
  return (
    <>
      <DemoHeader title="Payments" note="Record money that has changed hands" />
      <DemoBody>
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2 [&>*]:min-w-0">
          <Card padding="none">
            <div className="px-4 pt-4 pb-3 md:px-5">
              <SectionTitle
                icon={<HandCoins />}
                title="Settle up"
                note={
                  transfers.length === 0
                    ? 'Everyone is at ₹0'
                    : 'The fewest payments that bring everyone to ₹0'
                }
              />
            </div>
            {transfers.length === 0 ? (
              <p className="text-small text-ink-muted px-4 pb-4 md:px-5">
                Nothing left to settle this month.
              </p>
            ) : (
              <ul className="divide-line divide-y">
                {transfers.map((t) => (
                  <li
                    key={`${t.fromMemberId}-${t.toMemberId}`}
                    className="flex flex-wrap items-center gap-3 px-4 py-3 md:px-5"
                  >
                    <TransferText
                      from={nameOf(t.fromMemberId)}
                      to={nameOf(t.toMemberId, 'object')}
                      you={t.fromMemberId === youId}
                    />
                    <Amount paise={t.amountPaise} className="font-medium" />
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`Record payment from ${nameOf(t.fromMemberId)} to ${nameOf(t.toMemberId, 'object')}`}
                      onClick={() => {
                        dispatch({
                          type: 'recordPayment',
                          fromId: t.fromMemberId,
                          toId: t.toMemberId,
                          amount: t.amountPaise,
                          method: 'upi',
                        });
                        toast(
                          'Payment recorded',
                          'success',
                          `${formatPaise(t.amountPaise)} from ${nameOf(t.fromMemberId)}.`,
                        );
                      }}
                    >
                      Record payment
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-small text-ink-muted border-line border-t px-4 py-3 md:px-5">
              In a real group, opening a UPI app never marks anything paid. A payment counts only once it is
              recorded and confirmed.
            </p>
          </Card>

          <Card padding="none">
            <div className="px-4 pt-4 pb-3 md:px-5">
              <SectionTitle
                icon={<Wallet />}
                title="Recorded payments"
                note={plural(recorded.filter((p) => !p.voided).length, 'payment')}
              />
            </div>
            {recorded.length === 0 ? (
              <EmptyState
                icon={<Wallet />}
                title="No payments yet"
                description="Record a payment from the settle-up list and balances update straight away."
              />
            ) : (
              <ul className="divide-line divide-y">
                {recorded.map((p) => (
                  <li
                    key={p.id}
                    className={cn('flex items-center gap-3 px-4 py-3 md:px-5', p.voided && 'opacity-60')}
                  >
                    <div className="min-w-0 flex-1">
                      <TransferText
                        from={nameOf(p.fromId)}
                        to={nameOf(p.toId, 'object')}
                        you={p.fromId === youId}
                      />
                      <p className="text-caption text-ink-muted">
                        {dayLabel(p.date)}, {p.method === 'upi' ? 'UPI' : 'Cash'}
                        {p.voided && ', voided'}
                      </p>
                    </div>
                    <Amount paise={p.amount} className={cn('font-medium', p.voided && 'line-through')} />
                    {!p.voided && (
                      <Button
                        size="sm"
                        variant="ghost"
                        leadingIcon={<Ban className="size-4" />}
                        aria-label={`Void payment from ${nameOf(p.fromId)}`}
                        onClick={() => {
                          dispatch({ type: 'voidPayment', id: p.id });
                          toast('Payment voided', 'info');
                        }}
                      >
                        Void
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </DemoBody>
    </>
  );
}
