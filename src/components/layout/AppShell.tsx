import { SiteCredit } from './SiteCredit';
import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Match the path exactly (for index routes). */
  end?: boolean;
}

export interface PrimaryAction {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
}

export interface AppShellProps {
  /** Shown at the top of the desktop rail, e.g. the group name. */
  title: string;
  subtitle?: string;
  /** Up to four destinations. */
  nav: readonly NavItem[];
  primaryAction?: PrimaryAction;
  /** Bottom of the desktop rail (e.g. theme switcher, account). */
  railFooter?: ReactNode;
  children: ReactNode;
}

/**
 * App frame. Phones: content + floating bottom navigation with an optional centred primary action
 * in the thumb zone. md and up: a left navigation rail with the same destinations.
 */
export function AppShell({ title, subtitle, nav, primaryAction, railFooter, children }: AppShellProps) {
  const half = Math.ceil(nav.length / 2);
  const left = primaryAction ? nav.slice(0, half) : nav;
  const right = primaryAction ? nav.slice(half) : [];

  return (
    <div className="min-h-dvh md:flex">
      <a
        href="#main"
        className="rounded-control bg-accent text-on-accent sr-only z-50 px-4 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      <aside className="border-line sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r px-3 py-5 md:flex">
        <div className="px-3">
          <p className="font-display text-title truncate font-semibold">{title}</p>
          {subtitle !== undefined && <p className="text-small text-ink-muted truncate">{subtitle}</p>}
        </div>
        {primaryAction && (
          <button
            type="button"
            onClick={primaryAction.onClick}
            className="rounded-control bg-accent text-on-accent hover:bg-accent-strong mx-1 mt-6 flex h-11 items-center gap-2 px-4 font-medium transition-colors"
          >
            <primaryAction.icon className="size-5" aria-hidden="true" />
            {primaryAction.label}
          </button>
        )}
        <nav aria-label="Main" className="mt-6 flex flex-col gap-1">
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end ?? false}
              className={({ isActive }) =>
                cn(
                  'rounded-control text-body flex h-11 items-center gap-3 px-3 font-medium transition-colors',
                  isActive
                    ? 'bg-accent-soft text-accent'
                    : 'text-ink-muted hover:bg-surface-sunken hover:text-ink',
                )
              }
            >
              <item.icon className="size-5" aria-hidden="true" />
              {item.label}
            </NavLink>
          ))}
        </nav>
        {railFooter !== undefined && <div className="mt-auto px-1">{railFooter}</div>}
      </aside>

      <main id="main" className="min-w-0 flex-1 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-10">
        {children}
        <SiteCredit />
      </main>

      <nav
        aria-label="Main"
        className="glass border-line shadow-float fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 rounded-[1.375rem] border md:hidden"
      >
        <ul className="flex h-16 items-center px-1.5">
          {left.map((item) => (
            <BottomNavLink key={item.to} item={item} />
          ))}
          {primaryAction && (
            <li className="flex flex-1 justify-center">
              <button
                type="button"
                onClick={primaryAction.onClick}
                aria-label={primaryAction.label}
                className="bg-accent text-on-accent shadow-float flex size-12 items-center justify-center rounded-full transition-transform active:scale-95"
              >
                <primaryAction.icon className="size-6" aria-hidden="true" />
              </button>
            </li>
          )}
          {right.map((item) => (
            <BottomNavLink key={item.to} item={item} />
          ))}
        </ul>
      </nav>
    </div>
  );
}

function BottomNavLink({ item }: { item: NavItem }) {
  return (
    <li className="flex flex-1 justify-center">
      <NavLink
        to={item.to}
        end={item.end ?? false}
        className={({ isActive }) =>
          cn(
            'flex h-14 w-full max-w-20 flex-col items-center justify-center gap-0.5 rounded-2xl text-[0.6875rem] font-medium transition-colors',
            isActive ? 'text-accent' : 'text-ink-muted',
          )
        }
      >
        <item.icon className="size-[1.375rem]" aria-hidden="true" />
        {item.label}
      </NavLink>
    </li>
  );
}
