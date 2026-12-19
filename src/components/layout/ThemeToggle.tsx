import { motion, useReducedMotion } from 'motion/react';
import { useId, useSyncExternalStore } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { resolveTheme, useThemeStore, type ThemePreference } from '@/app/theme';
import { cn } from '@/lib/cn';

const darkQuery = '(prefers-color-scheme: dark)';

function subscribeSystem(callback: () => void) {
  const mql = window.matchMedia(darkQuery);
  mql.addEventListener('change', callback);
  return () => {
    mql.removeEventListener('change', callback);
  };
}

/** The theme actually showing, including "Auto" resolved against the OS setting. */
export function useResolvedTheme(): 'light' | 'dark' {
  const preference = useThemeStore((state) => state.preference);
  const systemDark = useSyncExternalStore(subscribeSystem, () => window.matchMedia(darkQuery).matches);
  return preference === 'system' ? (systemDark ? 'dark' : 'light') : resolveTheme(preference);
}

const options: { value: ThemePreference; label: string; name: string; Icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', name: 'Light theme', Icon: Sun },
  { value: 'system', label: 'Auto', name: 'Match device theme', Icon: Monitor },
  { value: 'dark', label: 'Dark', name: 'Dark theme', Icon: Moon },
];

/**
 * Light / Auto / Dark selector. A thumb slides under the chosen option.
 * Built on native radio inputs: arrow keys move between options and screen readers announce the group.
 * Compact (icons only) by default; `showLabels` adds the words, for menus and settings.
 * `showLabels="desktop"` shows the words only on large screens and icons alone on phones and
 * tablets (including landscape), where the words don't fit.
 */
export function ThemeToggle({
  className,
  showLabels = false,
}: {
  className?: string;
  showLabels?: boolean | 'desktop';
}) {
  const desktopOnly = showLabels === 'desktop';
  const preference = useThemeStore((state) => state.preference);
  const setPreference = useThemeStore((state) => state.setPreference);
  const reduceMotion = useReducedMotion() ?? false;
  const name = useId();
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === preference),
  );

  return (
    <fieldset
      className={cn(
        'border-line bg-surface-sunken relative inline-grid shrink-0 grid-cols-3 rounded-full border p-0.5',
        desktopOnly ? 'w-[6.75rem] lg:w-full' : showLabels ? 'w-full' : 'w-[5.75rem]',
        className,
      )}
    >
      <legend className="sr-only">Theme</legend>
      <motion.span
        aria-hidden="true"
        className="bg-surface border-line absolute top-0.5 bottom-0.5 left-0.5 rounded-full border shadow-[0_1px_2px_rgb(6_16_15/0.14)]"
        style={{ width: 'calc((100% - 0.25rem) / 3)' }}
        initial={false}
        animate={{ x: `${String(index * 100)}%` }}
        transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 38 }}
      />
      {options.map(({ value, label, name: accessibleName, Icon }) => (
        <label key={value} className="relative" title={accessibleName}>
          <input
            type="radio"
            name={name}
            value={value}
            checked={preference === value}
            aria-label={accessibleName}
            onChange={() => {
              setPreference(value);
            }}
            className="peer sr-only"
          />
          <span
            className={cn(
              'flex cursor-pointer items-center justify-center gap-1.5 rounded-full transition-colors duration-150',
              showLabels !== false ? 'text-ink-muted' : 'text-ink-subtle',
              'hover:text-ink peer-checked:text-ink',
              'peer-focus-visible:outline-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1',
              desktopOnly
                ? 'lg:text-small h-8 lg:h-9 lg:font-medium'
                : showLabels
                  ? 'text-small h-9 font-medium'
                  : 'h-7',
            )}
          >
            <Icon className="size-[15px]" strokeWidth={2} aria-hidden="true" />
            {desktopOnly ? <span className="hidden lg:inline">{label}</span> : showLabels && label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
