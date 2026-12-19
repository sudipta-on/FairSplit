import { cn } from '@/lib/cn';
import { formatPaise, paiseParts } from '@/lib/money';

export interface AmountProps {
  paise: bigint;
  /** Colour by sign: positive = receive (green), negative = owe (red). */
  toned?: boolean;
  signed?: boolean;
  className?: string;
}

/** Inline amount for lists and tables: tabular figures so columns line up. */
export function Amount({ paise, toned = false, signed = false, className }: AmountProps) {
  return (
    <span
      className={cn(
        'tabular font-medium',
        toned && (paise > 0n ? 'text-receive' : paise < 0n ? 'text-owe' : 'text-ink-muted'),
        className,
      )}
    >
      {formatPaise(paise, { signed })}
    </span>
  );
}

export interface BalanceFigureProps {
  /** Net balance in paise. Positive: the group owes you. Negative: you owe the group. */
  paise: bigint;
  className?: string;
}

/**
 * The signature element: a person's net balance set large in the display face,
 * with the rupee sign and paise tucked small so the whole-rupee figure reads first.
 */
export function BalanceFigure({ paise, className }: BalanceFigureProps) {
  const abs = paise < 0n ? -paise : paise;
  const parts = paiseParts(abs, { trimZeroPaise: abs === 0n });
  const state = paise > 0n ? 'receive' : paise < 0n ? 'owe' : 'settled';
  const caption = { receive: "You'll receive", owe: 'You owe', settled: "You're settled up" }[state];
  const spoken = state === 'settled' ? caption : `${caption} ${formatPaise(abs)}`;

  return (
    <div className={className} role="group" aria-label={spoken}>
      <p className="text-small text-ink-muted font-medium" aria-hidden="true">
        {caption}
      </p>
      <p
        aria-hidden="true"
        className={cn(
          'font-display mt-1 flex items-start font-semibold tracking-[-0.035em] [font-variation-settings:"opsz"_96]',
          { receive: 'text-receive', owe: 'text-owe', settled: 'text-ink' }[state],
        )}
      >
        <span className="mt-[0.3em] mr-0.5 text-[1.5rem] leading-none font-medium">{parts.symbol}</span>
        <span className="text-figure md:text-[4.5rem]">{parts.rupees}</span>
        <span className="mt-[0.3em] ml-0.5 text-[1.5rem] leading-none font-medium">{parts.paise}</span>
      </p>
    </div>
  );
}
