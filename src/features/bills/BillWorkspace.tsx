import { CircleCheck, HandCoins, Wallet } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { cn } from '@/lib/cn';
import { monthLabel, type Bill } from '@/features/groups/api';
import { BillActionButtons, BillCornerActions, type PayMode } from './BillActions';
import { BillView } from './BillView';
import { summarizeBill } from './summary';

/**
 * A bill with its actions: the statement (copy PNG and download in its corner) and a panel with
 * the amount, Pay now, Share image and Copy text. The panel sits beside the statement when there
 * is room (a container query, so it works in a sheet as well as on a page) and above it otherwise,
 * so Pay now is the first thing on a phone.
 */
export function BillWorkspace({
  bill,
  getLink,
  pay,
  linkNote,
}: {
  bill: Bill;
  getLink: () => Promise<string | null>;
  pay: PayMode;
  /** One line under the buttons about what the shared link shows, or why there is none. */
  linkNote: string;
}) {
  const s = summarizeBill(bill);
  const kind = s.outcome.kind;
  const tone = kind === 'due' ? 'text-owe' : kind === 'receive' ? 'text-receive' : 'text-ink';
  const Icon = kind === 'due' ? Wallet : kind === 'receive' ? HandCoins : CircleCheck;
  const detail =
    kind === 'due'
      ? s.payTo !== null
        ? `To ${s.payTo}${bill.collector?.upi ? `, UPI ${bill.collector.upi}` : ''}`
        : 'Ask your moderator who to pay.'
      : kind === 'receive'
        ? 'The group pays this back. Your moderator records it when it’s done.'
        : 'Nothing to pay or get back.';

  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-[minmax(0,1fr)_21rem] @3xl:items-start @3xl:gap-5">
        <aside aria-label="Bill actions" className="@3xl:sticky @3xl:top-4 @3xl:col-start-2 @3xl:row-start-1">
          <Card padding="none" className="p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-small text-ink-muted min-w-0 truncate">
                {bill.memberName}, {monthLabel(bill.month)}
              </p>
              <span
                className={cn(
                  'text-caption inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-semibold',
                  kind === 'due'
                    ? 'bg-owe/12 text-owe'
                    : kind === 'receive'
                      ? 'bg-receive/12 text-receive'
                      : 'bg-accent-soft text-accent',
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {kind === 'due' ? 'To pay' : kind === 'receive' ? 'Refund' : 'Settled'}
              </span>
            </div>
            <p className="text-small mt-3 font-medium">{s.outcome.label}</p>
            <p className={cn('font-display tabular text-[2rem] leading-tight font-semibold', tone)}>
              {s.outcome.value}
            </p>
            <p className="text-small text-ink-muted mt-1 break-words">{detail}</p>
            <BillActionButtons bill={bill} getLink={getLink} pay={pay} className="mt-4" />
            <p className="text-caption text-ink-muted mt-3">{linkNote}</p>
          </Card>
        </aside>
        <div className="min-w-0 @3xl:col-start-1 @3xl:row-start-1">
          <BillView bill={bill} actions={<BillCornerActions bill={bill} />} />
        </div>
      </div>
    </div>
  );
}
