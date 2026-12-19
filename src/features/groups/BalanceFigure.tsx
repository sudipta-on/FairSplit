import { cn } from '@/lib/cn';
import { formatPaise } from '@/lib/money';
import { balanceStatus, type LedgerRow } from './api';

/**
 * A member's month-end position: "₹X due" in red, "₹X to get back" in green, or "Settled" only
 * when nothing is owed either way.
 */
export function BalanceFigure({
  row,
  layout = 'inline',
  className,
}: {
  row: Pick<LedgerRow, 'closing'>;
  /** inline: "₹500.00 due" on one line; stacked: the amount with a small caption under it. */
  layout?: 'inline' | 'stacked';
  className?: string;
}) {
  const s = balanceStatus(row);
  const tone = s.kind === 'due' ? 'text-owe' : s.kind === 'refund' ? 'text-receive' : 'text-ink-muted';
  const caption = s.kind === 'due' ? 'due' : s.kind === 'refund' ? 'to get back' : '';
  if (s.kind === 'settled')
    return <span className={cn('tabular font-semibold', tone, className)}>Settled</span>;
  if (layout === 'stacked')
    return (
      <span className={cn('text-right', className)}>
        <span className={cn('tabular block font-semibold', tone)}>{formatPaise(s.amount)}</span>
        <span className="text-caption text-ink-muted block">{caption}</span>
      </span>
    );
  return (
    <span className={cn('tabular font-semibold', tone, className)}>
      {formatPaise(s.amount)} {caption}
    </span>
  );
}
