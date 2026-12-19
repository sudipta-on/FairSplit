/**
 * What a bill says, worked out once and used by the on-screen bill, the shareable image and the
 * WhatsApp message, so they always agree. All amounts are bigint paise.
 */
import { formatPaise } from '@/lib/money';
import { monthLabel, type Bill } from '@/features/groups/api';
import { upiLink } from './upi';

export interface BillRow {
  label: string;
  value: string;
  hint?: string;
}

export interface BillSummary {
  title: string;
  rows: BillRow[];
  outcome: { kind: 'due' | 'receive' | 'settled'; label: string; value: string };
  /** Set when there is something to pay and the collector has a UPI ID. */
  upi: string | null;
  payTo: string | null;
}

function previousRow(balance: bigint): BillRow {
  if (balance < 0n) return { label: 'Previous months', value: formatPaise(-balance), hint: 'Still to pay' };
  if (balance > 0n) return { label: 'Previous months', value: formatPaise(balance), hint: 'In your favour' };
  return { label: 'Previous months', value: formatPaise(0n), hint: 'Nothing carried over' };
}

function paymentsRow(net: bigint): BillRow {
  if (net < 0n) return { label: 'Payments', value: formatPaise(-net), hint: 'Received from the group' };
  return { label: 'Payments made', value: formatPaise(net), hint: 'Recorded by your moderator' };
}

export function summarizeBill(bill: Bill): BillSummary {
  const month = monthLabel(bill.month);
  const outcome: BillSummary['outcome'] =
    bill.due > 0n
      ? { kind: 'due', label: 'Amount due', value: formatPaise(bill.due) }
      : bill.closingBalance > 0n
        ? { kind: 'receive', label: 'You will receive', value: formatPaise(bill.closingBalance) }
        : { kind: 'settled', label: 'All settled', value: formatPaise(0n) };
  const collector = bill.collector;
  const upi =
    outcome.kind === 'due' && collector?.upi
      ? upiLink({
          upiId: collector.upi,
          payeeName: collector.payeeName,
          amount: bill.due,
          note: `${bill.groupName} ${month}`,
        })
      : null;
  return {
    title: `${bill.groupName}: ${month}`,
    rows: [
      previousRow(bill.previousBalance),
      { label: 'Your share this month', value: formatPaise(bill.monthShare) },
      { label: 'Paid this month', value: formatPaise(bill.monthPaid), hint: 'Expenses you paid for' },
      paymentsRow(bill.monthCredits - bill.monthReceived),
    ],
    outcome,
    upi,
    payTo: collector ? collector.payeeName : null,
  };
}

/** The text that goes with a shared bill. */
export function billMessage(bill: Bill, link: string): string {
  const s = summarizeBill(bill);
  const lines = [
    `${bill.memberName}, your FairSplit bill for ${monthLabel(bill.month)} (${bill.groupName}).`,
    '',
    ...s.rows.map((r) => `${r.label}: ${r.value}${r.hint ? ` (${r.hint.toLowerCase()})` : ''}`),
    `${s.outcome.label}: ${s.outcome.value}`,
  ];
  if (s.outcome.kind === 'due' && s.payTo) lines.push(`Pay to: ${s.payTo}`);
  lines.push('', `See the bill: ${link}`);
  return lines.join('\n');
}

export interface StatementTile {
  label: string;
  value: string;
  note: string;
  tone?: 'owe' | 'receive';
}

/** The four figures at the top of a statement, in the order they add up. */
export function statementTiles(bill: Bill): StatementTile[] {
  const prev = bill.previousBalance;
  const net = bill.monthCredits - bill.monthReceived;
  const count = bill.lines.length;
  return [
    prev < 0n
      ? { label: 'Carried over', value: formatPaise(-prev), note: 'Owed from earlier months', tone: 'owe' }
      : prev > 0n
        ? { label: 'Carried over', value: formatPaise(prev), note: 'In your favour', tone: 'receive' }
        : { label: 'Carried over', value: formatPaise(0n), note: 'Nothing from earlier months' },
    {
      label: 'Share this month',
      value: formatPaise(bill.monthShare),
      note: count === 1 ? '1 expense' : `${String(count)} expenses`,
    },
    { label: 'Paid for the group', value: formatPaise(bill.monthPaid), note: 'Expenses you paid' },
    net < 0n
      ? { label: 'Payments received', value: formatPaise(-net), note: 'From the group' }
      : { label: 'Payments made', value: formatPaise(net), note: 'Recorded by the moderator' },
  ];
}

/** A short reference printed on the statement, e.g. "M-01/2026-12". */
export function statementNumber(bill: Bill) {
  return `${bill.memberCode || 'M'}/${bill.month.slice(0, 7)}`;
}

/** "18 Dec 2026, 4:05 pm IST" */
export function generatedLabel(bill: Bill) {
  const when = new Date(bill.generatedAt || Date.now());
  const text = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(when);
  return `${text} IST`;
}

/** The whole statement as plain text, for "Copy text". The link is added when there is one. */
export function billText(bill: Bill, link: string | null): string {
  const s = summarizeBill(bill);
  const lines = [
    `${bill.groupName}: statement for ${monthLabel(bill.month)}`,
    `Prepared for ${bill.memberName} (${statementNumber(bill)})`,
    '',
    ...statementTiles(bill).map((t) => `${t.label}: ${t.value} (${t.note.toLowerCase()})`),
    `${s.outcome.label}: ${s.outcome.value}`,
  ];
  if (bill.lines.length > 0) {
    lines.push('', 'Expenses this month (date, item, total, your share):');
    for (const l of bill.lines)
      lines.push(`${l.date}  ${l.title}  ${formatPaise(l.total)}  ${formatPaise(l.share)}`);
    lines.push(`Total share: ${formatPaise(bill.monthShare)}`);
  }
  if (s.outcome.kind === 'due' && bill.collector) {
    lines.push(
      '',
      `Pay to: ${bill.collector.payeeName}${bill.collector.upi ? ` (UPI: ${bill.collector.upi})` : ''}`,
    );
  }
  if (link) lines.push('', `See the bill: ${link}`);
  lines.push('', `Generated ${generatedLabel(bill)} with FairSplit`);
  return lines.join('\n');
}
