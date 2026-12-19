import { motion, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/cn';
import { COIN_C, COIN_PIECES, COIN_R, coinQuarters } from '@/components/ui/coinGeometry';

export type EmblemState = 'idle' | 'typing' | 'busy' | 'error' | 'success';

const PIECES = COIN_PIECES;
const C = COIN_C;
const R = COIN_R;
const quarters = coinQuarters;

/** Twelve little coins that fly out when sign-in succeeds, three in each friend's colour. */
const sparks = Array.from({ length: 12 }, (_, index) => {
  const angle = (index / 12) * Math.PI * 2 + 0.2;
  const reach = index % 2 === 0 ? 46 : 36;
  return {
    key: index,
    colour: PIECES[index % PIECES.length] ?? '#1aa3ad',
    x: Math.cos(angle) * reach,
    y: Math.sin(angle) * reach,
    size: index % 3 === 0 ? 3.6 : 2.6,
  };
});

/**
 * A ₹ coin split four ways, the sign-in form's mascot. It drifts apart while you type, spins while
 * signing in, shakes on a mistake and snaps back together with a tick, a ripple and a burst of
 * little coins once you're in.
 * Purely decorative: the form says everything in words too.
 */
export function SignInEmblem({ state, className }: { state: EmblemState; className?: string }) {
  const reduce = useReducedMotion() ?? false;
  const gap = state === 'success' ? 0 : state === 'typing' ? 4.5 : state === 'busy' ? 3 : 2;

  return (
    <motion.svg
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={cn('size-14 shrink-0 overflow-visible', className)}
      animate={state === 'error' && !reduce ? { x: [0, -6, 6, -4, 4, 0] } : { x: 0 }}
      transition={{ duration: 0.45 }}
    >
      <motion.g
        style={{ originX: '50%', originY: '50%' }}
        animate={reduce ? { rotate: 0 } : { rotate: state === 'success' ? 0 : 360 }}
        transition={
          reduce || state === 'success'
            ? { duration: 0.4 }
            : { duration: state === 'busy' ? 1.6 : 26, ease: 'linear', repeat: Infinity }
        }
      >
        {quarters.map((q) => (
          <motion.path
            key={q.colour}
            d={q.d}
            fill={q.colour}
            initial={false}
            animate={{ x: q.dx * gap, y: q.dy * gap }}
            transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 18 }}
          />
        ))}
      </motion.g>
      {state === 'success' && !reduce && (
        <g>
          {[0, 0.12].map((delay) => (
            <motion.circle
              key={delay}
              cx={C}
              cy={C}
              r={R}
              fill="none"
              strokeWidth={2}
              className="stroke-accent"
              initial={{ scale: 1, opacity: 0.6 }}
              animate={{ scale: 1.9, opacity: 0 }}
              style={{ originX: '50%', originY: '50%' }}
              transition={{ duration: 0.7, delay, ease: 'easeOut' }}
            />
          ))}
          {sparks.map((spark) => (
            <motion.circle
              key={spark.key}
              cx={C}
              cy={C}
              r={spark.size}
              fill={spark.colour}
              initial={{ x: 0, y: 0, opacity: 1, scale: 0.4 }}
              animate={{ x: spark.x, y: spark.y, opacity: 0, scale: 1 }}
              transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
            />
          ))}
        </g>
      )}
      <circle cx={C} cy={C} r={12} className="fill-surface" />
      {state === 'success' ? (
        <motion.path
          d="M26 32.5 L30.5 37 L38.5 28"
          fill="none"
          strokeWidth={3.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-receive"
          initial={{ pathLength: reduce ? 1 : 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.35, delay: reduce ? 0 : 0.15 }}
        />
      ) : (
        <text
          x={C}
          y={C + 5.5}
          textAnchor="middle"
          className="fill-ink font-display"
          style={{ fontSize: 16, fontWeight: 700 }}
        >
          ₹
        </text>
      )}
    </motion.svg>
  );
}
