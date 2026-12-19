import { useState, type SyntheticEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { parseRupees } from '@shared/money.ts';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { toast } from '@/components/ui/Toast';
import { requestReimbursement, todayInIndia } from './api';

const AMOUNT_PROBLEM: Record<string, string> = {
  empty: 'Enter how much you paid.',
  invalid: 'Enter an amount like 450 or 449.50.',
  too_many_decimals: 'Use at most two digits after the point.',
  not_positive: 'The amount must be more than zero.',
  too_large: 'The most one request can be is ₹10,00,000.',
};

/** Earliest date the server accepts (120 days back), as YYYY-MM-DD. */
function earliestDate(today: string) {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 120);
  return d.toISOString().slice(0, 10);
}

/**
 * A member asks the moderators to add something they paid for out of pocket. The moderators get
 * an alert; nothing changes in the accounts until a moderator adds the expense.
 */
export function ReimbursementSheet({
  open,
  onOpenChange,
  groupId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Ask to be paid back"
      description="Your moderator gets an alert and can add it as an expense you paid for."
    >
      <ReimbursementForm
        groupId={groupId}
        onDone={() => {
          onOpenChange(false);
        }}
      />
    </Sheet>
  );
}

function ReimbursementForm({ groupId, onDone }: { groupId: string; onDone: () => void }) {
  const today = todayInIndia();
  const [amount, setAmount] = useState('');
  const [title, setTitle] = useState('');
  const [spentOn, setSpentOn] = useState(today);
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const parsed = parseRupees(amount);
  const amountError = submitted && !parsed.ok ? AMOUNT_PROBLEM[parsed.reason] : undefined;
  const titleError =
    submitted && title.trim() === '' ? 'Say what it was for, like “Gas cylinder”.' : undefined;
  const dateError =
    submitted && (spentOn === '' || spentOn > today || spentOn < earliestDate(today))
      ? 'Choose the date you paid, within the last 4 months.'
      : undefined;

  const send = useMutation({
    mutationFn: requestReimbursement,
    onSuccess: () => {
      toast('Request sent', 'success', 'Your moderator will see it in their alerts.');
      onDone();
    },
    onError: (error) => {
      toast("Request wasn't sent", 'error', error.message);
    },
  });

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (
      !parsed.ok ||
      title.trim() === '' ||
      spentOn === '' ||
      spentOn > today ||
      spentOn < earliestDate(today)
    )
      return;
    send.mutate({ groupId, amount: parsed.paise, title: title.trim(), spentOn, message });
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_1.4fr]">
        <Input
          label="Amount you paid"
          leading="₹"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={amount}
          error={amountError}
          onChange={(event) => {
            setAmount(event.target.value);
          }}
        />
        <Input
          label="What for"
          placeholder="Gas cylinder, cleaning supplies…"
          maxLength={80}
          value={title}
          error={titleError}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
        />
      </div>
      <Input
        label="Date you paid"
        type="date"
        min={earliestDate(today)}
        max={today}
        value={spentOn}
        error={dateError}
        onChange={(event) => {
          setSpentOn(event.target.value);
        }}
      />
      <Textarea
        label="Message for your moderator (optional)"
        hint="Where you bought it, who it was for, or where the receipt is."
        maxLength={500}
        rows={3}
        value={message}
        onChange={(event) => {
          setMessage(event.target.value);
        }}
      />
      <Button type="submit" size="lg" fullWidth loading={send.isPending}>
        Send request
      </Button>
    </form>
  );
}
