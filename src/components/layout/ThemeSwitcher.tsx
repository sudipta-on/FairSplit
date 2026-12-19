import type { ReactNode } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useThemeStore, type ThemePreference } from '@/app/theme';
import { Segmented } from '@/components/ui/Segmented';

const options = [
  { value: 'light', label: 'Light', icon: <Sun aria-hidden="true" /> },
  { value: 'dark', label: 'Dark', icon: <Moon aria-hidden="true" /> },
  { value: 'system', label: 'Auto', icon: <Monitor aria-hidden="true" /> },
] as const satisfies readonly { value: ThemePreference; label: string; icon: ReactNode }[];

const compactOptions = options.map(({ value, label }) => ({ value, label }));

/** `compact` drops the icons so it fits narrow spaces such as the desktop navigation rail. */
export function ThemeSwitcher({ className, compact = false }: { className?: string; compact?: boolean }) {
  const preference = useThemeStore((state) => state.preference);
  const setPreference = useThemeStore((state) => state.setPreference);
  return (
    <Segmented
      label="Appearance"
      options={compact ? compactOptions : options}
      value={preference}
      onChange={setPreference}
      className={className}
    />
  );
}
