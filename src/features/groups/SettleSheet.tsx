import { useState, type SyntheticEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { parseRupees } from '@shared/money.ts';
import { Avatar } from '@/components/ui/Avatar';
import { BalanceFigure } from './BalanceFigure';
import { PersonStepper } from './BillSheet';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import { formatPaise } from '@/lib/money';
import {
  groupKeys,
  balanceStatus,
  ledgerRow,
  monthLabel,
  noActivity,
  paymentMethodLabel,
  recordSettlement,
  todayInIndia,
  type Dashboard,
  type PaymentMethod,
} from './api';
import { paiseToInput } from './split';

type Direction = 'pay' | 'refund';

const AMOUNT_PROBLEM: Record<string, string> = {
  empty: 'Enter the amount.',
  invalid: 'Enter an amount like 450 or 449.50.',
  too_many_decimals: 'Use at most two digits after the point.',
  not_positive: 'The amount must be more than zero.',
  too_large: 'The most one payment can be is ₹10,00,000.',
};

/**
 * "Settle bills": the moderator records money that has actually arrived. Opening a UPI app or
 * scanning a code never records anything; only this form does, and the server checks it again.
 */
export function SettleSheet({
  open,
  onOpenChange,
  dashboard,
  memberId = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dashboard: Dashboard;
  /** Start on this member's form; otherwise the sheet opens on the list of who still owes. */
  memberId?: string | null;
}) {
  const [picked, setPicked] = useState<string | null>(memberId);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setPicked(memberId);
  }
  const closed = dashboard.closedAt !== null;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Settle bills"
      description={`Record payments for ${monthLabel(dashboard.month)}.`}
    >
      {closed ? (
        <p className="text-small text-ink-muted">
          {monthLabel(dashboard.month)} is closed. Reopen it from History, or record the payment in the
          current month.
        </p>
      ) : picked === null ? (
        <WhoOwes dashboard={dashboard} onPick={setPicked} />
      ) : (
        <div className="flex flex-col gap-4">
          <PersonStepper
            people={byDue(dashboard).map((r) => r.member)}
            currentId={picked}
            onChange={(m) => {
              setPicked(m.id);
            }}
          />
          <SettleForm
            key={picked}
            dashboard={dashboard}
            memberId={picked}
            onBack={
              memberId === null
                ? () => {
                    setPicked(null);
                  }
                : undefined
            }
            onDone={() => {
              onOpenChange(false);
            }}
          />
        </div>
      )}
    </Sheet>
  );
}

/**
 * Active members in the order of the list and of the previous / next arrows: most due first, then
 * those the group has to pay back (most first), then the settled.
 */
function byDue(dashboard: Dashboard) {
  return dashboard.members
    .filter((m) => m.status !== 'inactive')
    .map((m) => ({ member: m, row: ledgerRow(m.id, dashboard.activity.get(m.id) ?? noActivity) }))
    .sort((a, b) => {
      const byKind = rank(a.row.closing) - rank(b.row.closing);
      if (byKind !== 0) return byKind;
      const sizeA = a.row.closing < 0n ? -a.row.closing : a.row.closing;
      const sizeB = b.row.closing < 0n ? -b.row.closing : b.row.closing;
      return sizeA > sizeB ? -1 : sizeA < sizeB ? 1 : 0;
    });
}

function rank(closing: bigint) {
  return closing < 0n ? 0 : closing > 0n ? 1 : 2;
}

function WhoOwes({ dashboard, onPick }: { dashboard: Dashboard; onPick: (id: string) => void }) {
  const rows = byDue(dashboard);
  const owing = rows.filter((r) => r.row.closing < 0n);
  const owed = rows.filter((r) => r.row.closing > 0n && r.member.id !== dashboard.group.collectorId);
  const parts = [
    owing.length > 0
      ? `${String(owing.length)} ${owing.length === 1 ? 'person still owes' : 'people still owe'}`
      : null,
    owed.length > 0 ? `${String(owed.length)} ${owed.length === 1 ? 'is' : 'are'} owed money back` : null,
  ].filter(Boolean);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-small text-ink-muted">
        {parts.length === 0
          ? 'Everyone is settled this month. You can still record a payment for anyone.'
          : `${parts.join(', and ')}. Choose who paid, or who is being paid back.`}
      </p>
      <ul className="border-line divide-line rounded-control divide-y border">
        {rows.map(({ member, row }) => (
          <li key={member.id}>
            <button
              type="button"
              onClick={() => {
                onPick(member.id);
              }}
              className="hover:bg-surface-sunken flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors"
            >
              <Avatar name={member.name} avatarId={member.avatarId} size="sm" />
              <span className="min-w-0 flex-1 truncate font-medium">{member.name}</span>
              <BalanceFigure row={row} layout="stacked" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SettleForm({
  dashboard,
  memberId,
  onBack,
  onDone,
}: {
  dashboard: Dashboard;
  memberId: string;
  onBack: (() => void) | undefined;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const member = dashboard.members.find((m) => m.id === memberId);
  const row = ledgerRow(memberId, dashboard.activity.get(memberId) ?? noActivity);
  const collectorId = dashboard.group.collectorId;
  const isCollector = collectorId === memberId;
  const others = dashboard.members.filter((m) => m.id !== memberId && m.status !== 'inactive');
  // The other side of the payment: the collector, else the moderator, else anyone.
  const defaultOther =
    collectorId !== null && !isCollector
      ? collectorId
      : dashboard.me.memberId !== memberId
        ? dashboard.me.memberId
        : (others[0]?.id ?? '');
  // Someone the group owes is paid back; everyone else pays. The collector gets their money back as
  // members pay them, so they default to paying (handing on what they hold).
  const [direction, setDirection] = useState<Direction>(row.closing > 0n && !isCollector ? 'refund' : 'pay');
  const suggested = (d: Direction) =>
    d === 'pay' ? (row.closing < 0n ? -row.closing : 0n) : row.closing > 0n ? row.closing : 0n;
  const [other, setOther] = useState(defaultOther);
  const [amount, setAmount] = useState(() => {
    const first = suggested(row.closing > 0n && !isCollector ? 'refund' : 'pay');
    return first > 0n ? paiseToInput(first) : '';
  });
  const [paidOn, setPaidOn] = useState(todayInIndia());
  const [method, setMethod] = useState<PaymentMethod>('upi');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const parsed = parseRupees(amount);
  const amountError = submitted && !parsed.ok ? AMOUNT_PROBLEM[parsed.reason] : undefined;
  const otherName = dashboard.members.find((m) => m.id === other)?.name ?? 'them';
  const fromId = direction === 'pay' ? memberId : other;
  const toId = direction === 'pay' ? other : memberId;

  const save = useMutation({
    mutationFn: (paise: bigint) =>
      recordSettlement({
        groupId: dashboard.group.id,
        fromId,
        toId,
        amount: paise,
        month: dashboard.month,
        paidOn,
        method,
        reference,
        note,
      }),
    onSuccess: async (_id, paise) => {
      await queryClient.invalidateQueries({ queryKey: groupKeys.all });
      await queryClient.invalidateQueries({ queryKey: ['bill'] });
      const who = member?.name ?? 'Member';
      toast(
        direction === 'pay' ? 'Payment recorded' : 'Refund recorded',
        'success',
        direction === 'pay'
          ? `${who} paid ${formatPaise(paise)} to ${otherName}.`
          : `${otherName} paid ${formatPaise(paise)} back to ${who}.`,
      );
      onDone();
    },
    onError: (e) => {
      toast("Payment wasn't recorded", 'error', e.message);
    },
  });

  if (!member) return null;

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (!parsed.ok || other === '') return;
    save.mutate(parsed.paise);
  };

  const paise = parsed.ok ? parsed.paise : null;
  // Paying in moves the balance up toward zero; being paid back moves it down toward zero.
  const after = paise !== null ? (direction === 'pay' ? row.closing + paise : row.closing - paise) : null;
  const status = balanceStatus(row);

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      {onBack && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2 self-start"
          leadingIcon={<ArrowLeft className="size-4" />}
          onClick={onBack}
        >
          Everyone
        </Button>
      )}
      <div className="bg-surface-sunken rounded-card flex items-center gap-3 p-3">
        <Avatar name={member.name} avatarId={member.avatarId} size="md" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{member.name}</p>
          <p className="text-small text-ink-muted">
            Share {formatPaise(row.share)}
            {row.previousDue > 0n ? `, ${formatPaise(row.previousDue)} from earlier` : ''}
          </p>
        </div>
        <div className="text-right">
          <p
            className={cn(
              'tabular font-semibold',
              status.kind === 'due' ? 'text-owe' : status.kind === 'refund' ? 'text-receive' : '',
            )}
          >
            {status.kind === 'settled' ? 'Settled' : formatPaise(status.amount)}
          </p>
          <p className="text-caption text-ink-muted">
            {status.kind === 'due' ? 'due now' : status.kind === 'refund' ? 'to get back' : 'nothing due'}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-small font-medium">What happened</span>
        <Segmented
          label="What happened"
          className="w-full"
          value={direction}
          onChange={(next) => {
            setDirection(next);
            const s = suggested(next);
            setAmount(s > 0n ? paiseToInput(s) : '');
            setSubmitted(false);
          }}
          options={[
            { value: 'pay', label: `${member.name} paid` },
            { value: 'refund', label: `${member.name} was paid back` },
          ]}
        />
        {direction === 'refund' && isCollector && row.closing > 0n && (
          <p className="text-caption text-ink-muted">
            As the collector, {member.name} gets this back as members pay their bills. Record a refund only if
            someone paid {member.name} directly.
          </p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label={direction === 'pay' ? 'Amount paid' : 'Amount paid back'}
          leading="₹"
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          error={amountError}
          onChange={(event) => {
            setAmount(event.target.value);
          }}
          className="[&_input]:font-display [&_input]:text-[1.2rem] [&_input]:font-semibold"
        />
        <Select
          label={direction === 'pay' ? 'Paid to' : 'Paid back by'}
          value={other}
          options={others.map((m) => ({
            value: m.id,
            label:
              m.id === dashboard.group.collectorId
                ? `${m.name} (collector)`
                : m.id === dashboard.me.memberId
                  ? `${m.name} (you)`
                  : m.name,
          }))}
          onChange={(event) => {
            setOther(event.target.value);
          }}
        />
        <Input
          label="Paid on"
          type="date"
          max={todayInIndia()}
          value={paidOn}
          onChange={(event) => {
            setPaidOn(event.target.value);
          }}
        />
        <Input
          label="Reference (optional)"
          placeholder="UPI ref / UTR"
          maxLength={60}
          autoComplete="off"
          value={reference}
          onChange={(event) => {
            setReference(event.target.value);
          }}
        />
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-small font-medium">How it was paid</span>
        <Segmented
          label="How it was paid"
          className="w-full"
          value={method}
          onChange={setMethod}
          options={(['upi', 'cash', 'bank', 'other'] as const).map((m) => ({
            value: m,
            label: m === 'bank' ? 'Bank' : paymentMethodLabel[m],
          }))}
        />
      </div>
      <Input
        label="Note (optional)"
        maxLength={200}
        value={note}
        onChange={(event) => {
          setNote(event.target.value);
        }}
      />
      {after !== null && (
        <p className="text-small flex items-center gap-2" role="status">
          <CheckCircle2 className="text-receive size-4 shrink-0" aria-hidden="true" />
          {after === 0n
            ? `${member.name} will be fully settled.`
            : after > 0n
              ? `${member.name} will still be owed ${formatPaise(after)}.`
              : `${member.name} will still owe ${formatPaise(-after)}.`}
        </p>
      )}
      <p className="text-caption text-ink-muted">
        Only record money you have checked has arrived. Opening a UPI app or scanning the code doesn&apos;t
        count as paid.
      </p>
      <Button type="submit" size="lg" fullWidth loading={save.isPending} disabled={other === ''}>
        {direction === 'pay'
          ? paise !== null
            ? `Record ${formatPaise(paise)} payment`
            : 'Record payment'
          : paise !== null
            ? `Record ${formatPaise(paise)} refund`
            : 'Record refund'}
      </Button>
    </form>
  );
}
