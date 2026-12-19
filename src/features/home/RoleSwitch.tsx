import { useId } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ShieldCheck, Users } from 'lucide-react';
import { cn } from '@/lib/cn';

type Role = 'member' | 'moderator';

const ROLES: readonly { value: Role; label: string; icon: typeof Users }[] = [
  { value: 'member', label: 'Member', icon: Users },
  { value: 'moderator', label: 'Moderator', icon: ShieldCheck },
];

/**
 * "Sign in as" Member or Moderator: a recessed track with a glossy, raised button that slides to the
 * chosen side. Native radios underneath, so arrow keys and screen readers work as usual.
 */
export function RoleSwitch({ value, onChange }: { value: Role; onChange: (value: Role) => void }) {
  const name = useId();
  const reduce = useReducedMotion() ?? false;
  return (
    <fieldset className="gloss-track mx-auto grid w-full max-w-sm grid-cols-2 rounded-2xl p-1.5">
      <legend className="sr-only">Sign in as</legend>
      {ROLES.map(({ value: role, label, icon: Icon }) => {
        const active = role === value;
        return (
          <label key={role} className="relative">
            <input
              type="radio"
              name={name}
              value={role}
              checked={active}
              onChange={() => {
                onChange(role);
              }}
              className="peer sr-only"
            />
            {active && (
              <motion.span
                layoutId={`${name}-thumb`}
                aria-hidden="true"
                className="gloss-accent absolute inset-0 rounded-xl"
                transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 34 }}
              />
            )}
            <span
              className={cn(
                'press-3d relative flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl',
                'text-small font-semibold select-none',
                'peer-focus-visible:outline-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2',
                active ? 'text-on-accent' : 'text-ink-muted hover:text-ink',
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              {label}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
