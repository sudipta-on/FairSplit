import type { CSSProperties } from 'react';
import { cn } from '@/lib/cn';
import { COIN_C, coinQuarters } from './coinGeometry';

/**
 * The FairSplit logo mark. With `spin`, the four quarters spread a little and turn once when the
 * surrounding `group` (usually the logo link) is hovered, focused or tapped, while the ₹ stays
 * upright. Reduced-motion users see it still.
 */
export function CoinMark({ className, spin = false }: { className?: string; spin?: boolean }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={cn('size-7 shrink-0 overflow-visible', className)}>
      <g
        className={cn(
          '[transform-origin:50%_50%] rotate-0 [transform-box:view-box]',
          spin &&
            'motion-safe:transition-transform motion-safe:duration-[800ms] motion-safe:ease-in-out motion-safe:group-hover:rotate-[360deg] motion-safe:group-focus-visible:rotate-[360deg] motion-safe:group-active:rotate-[360deg]',
        )}
      >
        {coinQuarters.map((q) => (
          <path
            key={q.colour}
            d={q.d}
            fill={q.colour}
            style={{ '--dx': `${String(q.dx * 2)}px`, '--dy': `${String(q.dy * 2)}px` } as CSSProperties}
            className={cn(
              'translate-x-(--dx) translate-y-(--dy)',
              spin &&
                'motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:translate-x-[calc(var(--dx)*2.2)] motion-safe:group-hover:translate-y-[calc(var(--dy)*2.2)]',
            )}
          />
        ))}
      </g>
      <circle cx={COIN_C} cy={COIN_C} r={12} className="fill-surface" />
      <text
        x={COIN_C}
        y={COIN_C + 5.5}
        textAnchor="middle"
        className="fill-ink font-display"
        style={{ fontSize: 16, fontWeight: 700 }}
      >
        ₹
      </text>
    </svg>
  );
}
