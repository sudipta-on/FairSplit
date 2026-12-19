import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  ChevronRight,
  ChevronsUpDown,
  Ellipsis,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  UserCog,
} from 'lucide-react';
import { brand } from '@/app/brand';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { fetchAccount, groupKeys } from '@/features/groups/api';
import { cn } from '@/lib/cn';
import { CoinMark } from '@/components/ui/CoinMark';
import type { StaffStatus } from '@/services/staffAuth';
import { AlertsBell } from '@/features/alerts/AlertsBell';
import { SiteCredit } from '@/components/layout/SiteCredit';
import { useStaffExit } from './StaffGate';

export interface StaffNavItem {
  to: string;
  label: string;
  icon: ReactNode;
  /** Small count shown beside the label, e.g. pending requests. */
  badge?: number | undefined;
  end?: boolean;
  /** False keeps it out of the phone tab bar (e.g. Account, which the profile sheet already opens). */
  mobile?: boolean;
  /** Sidebar heading this item sits under ("Group", "Money", "You"). Consecutive items share one. */
  section?: string;
}

/** Consecutive items with the same section, in order. */
function sectionsOf(items: StaffNavItem[]): { name: string; items: StaffNavItem[] }[] {
  const out: { name: string; items: StaffNavItem[] }[] = [];
  for (const item of items) {
    const name = item.section ?? '';
    const last = out[out.length - 1];
    if (last && last.name === name) last.items.push(item);
    else out.push({ name, items: [item] });
  }
  return out;
}

/** A raised button in the middle of the phone tab bar for the most common action. */
export interface QuickAction {
  to: string;
  label: string;
  icon: ReactNode;
}

export type Workspace = 'admin' | 'moderator' | 'member';

const workspaceHome: Record<Workspace, string> = { admin: '/admin', moderator: '/moderator', member: '/me' };
const workspaceTitle: Record<Workspace, string> = {
  admin: 'Console',
  moderator: 'Moderator',
  member: 'My groups',
};
const roleLabel: Record<Workspace, string> = {
  admin: 'Administrator',
  moderator: 'Moderator',
  member: 'Member',
};

function workspacesOf(staff: StaffStatus): Workspace[] {
  const list: Workspace[] = [];
  if (staff.isSuperadmin) list.push('admin');
  if (staff.moderatorGroups > 0) list.push('moderator');
  if (staff.memberGroups > 0) list.push('member');
  return list;
}

/** Only for accounts with more than one workspace, e.g. a moderator who is also a member elsewhere. */
function WorkspaceSwitch({
  current,
  staff,
  onDone,
}: {
  current: Workspace;
  staff: StaffStatus;
  onDone?: () => void;
}) {
  const navigate = useNavigate();
  const options = workspacesOf(staff);
  if (options.length < 2) return null;
  return (
    <Segmented
      label="Workspace"
      className="w-full"
      value={current}
      onChange={(next) => {
        onDone?.();
        void navigate(workspaceHome[next]);
      }}
      options={options.map((w) => ({ value: w, label: w === 'admin' ? 'Console' : roleLabel[w] }))}
    />
  );
}

function AccountActions({ onDone }: { onDone?: () => void }) {
  const { signOut, switchAccount } = useStaffExit();
  return (
    <div className="flex flex-col gap-1">
      <Button
        variant="ghost"
        size="sm"
        fullWidth
        className="justify-start"
        leadingIcon={<ArrowLeftRight className="size-4" />}
        onClick={() => {
          onDone?.();
          void switchAccount();
        }}
      >
        Switch account
      </Button>
      <Button
        variant="ghost"
        size="sm"
        fullWidth
        className="justify-start"
        leadingIcon={<LogOut className="size-4" />}
        onClick={() => {
          onDone?.();
          void signOut();
        }}
      >
        Sign out
      </Button>
    </div>
  );
}

/** The sidebar's profile button: opens a menu with the account page, theme and sign-out. */
function ProfileMenu({
  name,
  avatarId,
  role,
  accountPath,
  compact = false,
}: {
  name: string;
  avatarId: string | null;
  role: string;
  accountPath: string;
  /** The icon-only sidebar: just the avatar, with the menu opening to the side. */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const close = () => {
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      {open && (
        <div
          id={menuId}
          className={cn(
            'bg-surface border-line shadow-float rounded-card absolute z-40 flex flex-col gap-3 border p-3',
            compact ? 'bottom-0 left-full ml-3 w-60' : 'right-0 bottom-full left-0 mb-2',
          )}
        >
          <Link
            to={accountPath}
            onClick={close}
            className="rounded-control hover:bg-surface-sunken text-small flex items-center gap-2.5 px-2 py-2 font-medium transition-colors"
          >
            <UserCog className="text-ink-muted size-4" aria-hidden="true" />
            Profile and sign-in
          </Link>
          <div className="flex flex-col gap-1.5 px-2">
            <span className="text-caption text-ink-muted font-medium">Theme</span>
            <ThemeToggle />
          </div>
          <div className="border-line border-t pt-2">
            <AccountActions onDone={close} />
          </div>
        </div>
      )}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          setOpen((v) => !v);
        }}
        title={compact ? `${name}, ${role}` : undefined}
        className={cn(
          'rounded-control focus-visible:outline-accent flex w-full items-center gap-3 py-2 text-left transition-colors focus-visible:outline-2',
          compact ? 'justify-center px-0' : 'px-2',
          open ? 'bg-surface-sunken' : 'hover:bg-surface-sunken',
        )}
      >
        <Avatar name={name} avatarId={avatarId} size="sm" />
        {!compact && (
          <>
            <span className="min-w-0 flex-1">
              <span className="text-small block truncate font-medium">{name}</span>
              <span className="text-caption text-ink-muted block">{role}</span>
            </span>
            <ChevronsUpDown className="text-ink-subtle size-4 shrink-0" aria-hidden="true" />
          </>
        )}
        <span className="sr-only">Account menu</span>
      </button>
    </div>
  );
}

/** The sidebar's sections, each under a small heading (a thin rule in the icon-only rail). */
function NavItems({
  items,
  onNavigate,
  compact = false,
}: {
  items: StaffNavItem[];
  onNavigate?: () => void;
  /** Icons only, with the name in a tooltip on hover or keyboard focus. */
  compact?: boolean;
}) {
  const sections = sectionsOf(items);
  return (
    <div className="flex flex-col gap-4">
      {sections.map((section, index) => (
        <div key={`${section.name}-${String(index)}`} className="flex flex-col gap-1">
          {section.name !== '' &&
            (compact ? (
              index > 0 && <hr className="border-line mx-2 mb-1" aria-hidden="true" />
            ) : (
              <p className="text-caption text-ink-subtle px-3 pb-0.5 font-medium" aria-hidden="true">
                {section.name}
              </p>
            ))}
          <NavList items={section.items} compact={compact} {...(onNavigate ? { onNavigate } : {})} />
        </div>
      ))}
    </div>
  );
}

function NavList({
  items,
  onNavigate,
  compact,
}: {
  items: StaffNavItem[];
  onNavigate?: () => void;
  compact: boolean;
}) {
  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((item) => (
        <li key={item.to}>
          <NavLink
            to={item.to}
            end={item.end ?? false}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'rounded-control text-small group/nav relative flex h-10 items-center gap-3 font-medium transition-colors [&_svg]:size-[18px]',
                compact ? 'justify-center px-0' : 'px-3',
                isActive
                  ? 'bg-accent-soft text-accent before:bg-accent before:absolute before:top-2 before:bottom-2 before:left-0 before:w-[3px] before:rounded-full'
                  : 'text-ink-muted hover:bg-surface-sunken hover:text-ink',
              )
            }
          >
            {item.icon}
            {compact ? (
              <>
                <span
                  role="tooltip"
                  className="bg-ink text-canvas text-caption pointer-events-none absolute top-1/2 left-full z-50 ml-3 -translate-x-1 -translate-y-1/2 rounded-md px-2.5 py-1.5 font-medium whitespace-nowrap opacity-0 shadow-lg transition-all duration-150 group-hover/nav:translate-x-0 group-hover/nav:opacity-100 group-focus-visible/nav:translate-x-0 group-focus-visible/nav:opacity-100"
                >
                  {item.label}
                  {item.badge !== undefined && item.badge > 0 ? ` (${String(item.badge)})` : ''}
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className="bg-pending ring-surface absolute top-1.5 right-2.5 size-2.5 rounded-full ring-2"
                    aria-hidden="true"
                  />
                )}
              </>
            ) : (
              <>
                <span className="flex-1">{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="bg-pending text-caption min-w-5 rounded-full px-1.5 text-center leading-5 font-semibold text-white tabular-nums">
                    {item.badge}
                  </span>
                )}
              </>
            )}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

const SIDEBAR_KEY = 'fairsplit:sidebar';

/** Up to this many sections fit in the phone tab bar; with more, the last slot becomes "More". */
const MAX_TABS = 5;

const badgeDot = (count: number | undefined) =>
  count !== undefined && count > 0 ? (
    <span className="bg-pending ring-surface text-caption absolute -top-1.5 left-[calc(50%+4px)] min-w-[18px] rounded-full px-1 text-center text-[10px] leading-[18px] font-semibold text-white tabular-nums ring-2">
      {count > 99 ? '99+' : count}
    </span>
  ) : null;

function MobileTabBar({
  title,
  tabs,
  overflow,
  quickAction,
  moreOpen,
  onMore,
}: {
  title: string;
  tabs: StaffNavItem[];
  overflow: StaffNavItem[];
  quickAction: QuickAction | undefined;
  moreOpen: boolean;
  onMore: () => void;
}) {
  const middle = Math.ceil(tabs.length / 2);
  const overflowBadge = overflow.reduce((sum, item) => sum + (item.badge ?? 0), 0);
  const tabClass =
    'relative flex h-[3.75rem] flex-1 flex-col items-center justify-center gap-1 text-[10.5px] leading-none font-medium transition-colors [&_svg]:size-[21px]';
  return (
    <nav
      aria-label={title}
      className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.5rem)] md:hidden"
    >
      <ul className="glass border-line pointer-events-auto mx-auto flex max-w-lg rounded-[1.4rem] border px-1.5 shadow-[0_12px_32px_-10px_rgb(0_0_0/0.35)]">
        {tabs.map((item, index) => [
          quickAction && index === middle ? <QuickActionSlot key="quick" action={quickAction} /> : null,
          <li key={item.to} className="flex flex-1">
            <NavLink
              to={item.to}
              end={item.end ?? false}
              aria-label={item.badge ? `${item.label}, ${String(item.badge)} pending` : item.label}
              className={({ isActive }) => cn(tabClass, isActive ? 'text-accent' : 'text-ink-subtle')}
            >
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'relative grid h-7 w-12 place-items-center rounded-full transition-colors',
                      isActive && 'bg-accent-soft',
                    )}
                  >
                    {item.icon}
                    {badgeDot(item.badge)}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn('max-w-full truncate px-0.5', isActive && 'font-semibold')}
                  >
                    {item.label === 'Monthly ledger' ? 'Ledger' : item.label}
                  </span>
                </>
              )}
            </NavLink>
          </li>,
        ])}
        {quickAction && middle >= tabs.length && <QuickActionSlot action={quickAction} />}
        {overflow.length > 0 && (
          <li className="flex flex-1">
            <button
              type="button"
              aria-label={overflowBadge > 0 ? `More, ${String(overflowBadge)} pending` : 'More'}
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              onClick={onMore}
              className={cn(tabClass, moreOpen ? 'text-accent' : 'text-ink-subtle')}
            >
              <span
                className={cn(
                  'relative grid h-7 w-12 place-items-center rounded-full transition-colors',
                  moreOpen && 'bg-accent-soft',
                )}
              >
                <Ellipsis />
                {badgeDot(overflowBadge)}
              </span>
              <span aria-hidden="true" className={cn(moreOpen && 'font-semibold')}>
                More
              </span>
            </button>
          </li>
        )}
      </ul>
    </nav>
  );
}

function QuickActionSlot({ action }: { action: QuickAction }) {
  return (
    <li className="flex flex-1 justify-center">
      <Link
        to={action.to}
        aria-label={action.label}
        title={action.label}
        className="bg-accent text-on-accent ring-canvas shadow-float focus-visible:outline-accent -mt-4 grid size-14 place-items-center rounded-2xl ring-4 transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-95 [&_svg]:size-6"
      >
        {action.icon}
      </Link>
    </li>
  );
}

function BrandMark({ size }: { size: 'sm' | 'md' }) {
  return <CoinMark spin className={size === 'md' ? 'size-8' : 'size-7'} />;
}

/**
 * Layout for every signed-in workspace (console, moderator, member): a sidebar on wide screens; on
 * phones a bottom tab bar like a native app. Tapping your avatar opens the account sheet (theme,
 * workspace, sign out); "More" appears only when the sections don't fit.
 */
export function StaffShell({
  workspace,
  staff,
  staffId,
  items,
  quickAction,
  children,
}: {
  workspace: Workspace;
  staff: StaffStatus;
  staffId: string;
  items: StaffNavItem[];
  quickAction?: QuickAction | undefined;
  children: ReactNode;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const appearanceId = useId();
  const account = useQuery({ queryKey: groupKeys.account, queryFn: fetchAccount });
  const displayName = account.data?.name ?? staffId;
  const avatarId = account.data?.avatarId ?? null;
  const title = workspaceTitle[workspace];
  const mobileItems = items.filter((item) => item.mobile !== false);
  const slots = quickAction ? MAX_TABS - 1 : MAX_TABS;
  const fits = mobileItems.length <= slots;
  const tabs = fits ? mobileItems : mobileItems.slice(0, slots - 1);
  const overflow = fits ? [] : mobileItems.slice(slots - 1);
  const accountPath = `${workspaceHome[workspace]}/account`;
  // Wide screens: a full sidebar, or a slim rail of icons. The choice is remembered on this device.
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === 'collapsed';
    } catch {
      return false;
    }
  });
  const toggleSidebar = () => {
    setCollapsed((was) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, was ? 'expanded' : 'collapsed');
      } catch {
        // Private mode: the choice just isn't remembered.
      }
      return !was;
    });
  };

  return (
    <div
      className={cn(
        'bg-canvas min-h-dvh md:grid md:transition-[grid-template-columns] md:duration-300 md:ease-out',
        collapsed ? 'md:grid-cols-[4.5rem_1fr]' : 'md:grid-cols-[16rem_1fr]',
      )}
    >
      {/* Sidebar (md and up) */}
      <aside
        className="bg-surface border-line sticky top-0 z-20 hidden h-dvh flex-col border-r md:flex"
        data-collapsed={collapsed || undefined}
      >
        <div className={cn('flex items-center gap-2 pt-6 pb-5', collapsed ? 'flex-col px-2' : 'pr-3 pl-5')}>
          <Link
            to="/"
            className={cn('group flex min-w-0 items-center gap-2.5', !collapsed && 'flex-1')}
            aria-label={`${brand.name} home page`}
          >
            <BrandMark size="md" />
            {!collapsed && (
              <span className="min-w-0 leading-tight">
                <span className="font-display block font-semibold">{brand.name}</span>
                <span className="text-caption text-ink-muted block">{title}</span>
              </span>
            )}
          </Link>
          <AlertsBell workspace={workspace} />
        </div>
        <div className={collapsed ? 'px-2' : 'px-3'}>
          {!collapsed && (
            <div className="mb-4 px-1 empty:hidden">
              <WorkspaceSwitch current={workspace} staff={staff} />
            </div>
          )}
          <nav aria-label={title}>
            <NavItems items={items} compact={collapsed} />
          </nav>
        </div>
        <div className={cn('mt-auto flex flex-col gap-1', collapsed ? 'px-2' : 'px-3')}>
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            className={cn(
              'rounded-control text-small text-ink-muted hover:bg-surface-sunken hover:text-ink focus-visible:outline-accent mb-2 flex h-10 items-center gap-3 font-medium transition-colors focus-visible:outline-2 [&_svg]:size-[18px]',
              collapsed ? 'justify-center' : 'px-3',
            )}
          >
            {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
            {!collapsed && <span>Collapse</span>}
          </button>
        </div>
        <div className={cn('border-line border-t', collapsed ? 'p-2' : 'p-3')}>
          <ProfileMenu
            name={displayName}
            avatarId={avatarId}
            role={roleLabel[workspace]}
            accountPath={accountPath}
            compact={collapsed}
          />
        </div>
      </aside>

      {/* Phones: slim top bar with the logo (back to the home page) and your avatar (account sheet) */}
      <header className="glass border-line pt-safe sticky top-0 z-30 border-b md:hidden">
        <div className="flex h-14 items-center gap-2.5 px-4">
          <Link
            to="/"
            className="group flex min-w-0 flex-1 items-center gap-2.5"
            aria-label={`${brand.name} home page`}
          >
            <BrandMark size="sm" />
            <span className="font-display min-w-0 truncate font-semibold">
              {brand.name} <span className="text-ink-muted font-normal">{title}</span>
            </span>
          </Link>
          <AlertsBell workspace={workspace} />
          <button
            type="button"
            aria-label="Account and settings"
            aria-haspopup="dialog"
            aria-expanded={accountOpen}
            onClick={() => {
              setAccountOpen(true);
            }}
            className="focus-visible:outline-accent -mr-1 rounded-full p-1 focus-visible:outline-2"
          >
            <Avatar name={displayName} avatarId={avatarId} size="sm" />
          </button>
        </div>
      </header>
      <MobileTabBar
        title={title}
        tabs={tabs}
        quickAction={quickAction}
        overflow={overflow}
        moreOpen={moreOpen}
        onMore={() => {
          setMoreOpen(true);
        }}
      />
      {overflow.length > 0 && (
        <Sheet open={moreOpen} onOpenChange={setMoreOpen} title="More">
          <nav aria-label={`More ${title.toLowerCase()} sections`}>
            <ul className="grid grid-cols-2 gap-3">
              {overflow.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end ?? false}
                    onClick={() => {
                      setMoreOpen(false);
                    }}
                    className={({ isActive }) =>
                      cn(
                        'rounded-card relative flex h-24 flex-col justify-between border p-3.5 transition-colors [&_svg]:size-5',
                        isActive
                          ? 'border-accent bg-accent-soft text-accent'
                          : 'border-line bg-surface hover:bg-surface-sunken text-ink',
                      )
                    }
                  >
                    <span className="bg-surface-sunken text-accent grid size-9 place-items-center rounded-xl">
                      {item.icon}
                    </span>
                    <span className="text-small flex items-center justify-between gap-2 font-semibold">
                      {item.label}
                      {item.badge !== undefined && item.badge > 0 && (
                        <span className="bg-pending text-caption min-w-5 rounded-full px-1.5 text-center leading-5 font-semibold text-white tabular-nums">
                          {item.badge}
                        </span>
                      )}
                    </span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </Sheet>
      )}
      <Sheet open={accountOpen} onOpenChange={setAccountOpen} title="Account">
        <div className="flex flex-col gap-5">
          <Link
            to={accountPath}
            onClick={() => {
              setAccountOpen(false);
            }}
            className="bg-surface-sunken rounded-card hover:bg-line flex items-center gap-3 p-3 transition-colors"
          >
            <Avatar name={displayName} avatarId={avatarId} size="lg" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{displayName}</span>
              <span className="text-small text-ink-muted block truncate">
                {roleLabel[workspace]}
                {account.data?.email && account.data.email !== displayName ? `, ${account.data.email}` : ''}
              </span>
              <span className="text-small text-accent mt-0.5 flex items-center gap-1 font-medium">
                <UserCog className="size-3.5" aria-hidden="true" />
                Profile and password
              </span>
            </span>
            <ChevronRight className="text-ink-subtle size-5" aria-hidden="true" />
          </Link>
          <section aria-labelledby={appearanceId} className="flex flex-col gap-2">
            <h3 id={appearanceId} className="text-small text-ink-muted font-medium">
              Appearance
            </h3>
            <ThemeToggle showLabels />
          </section>
          {workspacesOf(staff).length > 1 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-small text-ink-muted font-medium">Workspace</h3>
              <WorkspaceSwitch
                current={workspace}
                staff={staff}
                onDone={() => {
                  setAccountOpen(false);
                }}
              />
            </section>
          )}
          <div className="border-line border-t pt-3">
            <AccountActions
              onDone={() => {
                setAccountOpen(false);
              }}
            />
          </div>
        </div>
      </Sheet>

      <main className="min-w-0 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:pb-0">
        {children}
        <SiteCredit />
      </main>
    </div>
  );
}

/** Page title row inside a staff workspace. */
export function StaffPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-6">
      <div className="min-w-0">
        <h1 className="font-display text-headline font-semibold">{title}</h1>
        {description !== undefined && <p className="text-ink-muted mt-1">{description}</p>}
      </div>
      {actions !== undefined && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StaffPage({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-16 md:px-10 md:pt-10">{children}</div>;
}
