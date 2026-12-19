/**
 * Building blocks shared by the admin console screens, so every page has the same header, panels,
 * figures and activity list on phones and desktops.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import {
  Activity,
  ArrowRight,
  BadgeCheck,
  FilePen,
  FolderPlus,
  KeyRound,
  MailPlus,
  ShieldAlert,
  StickyNote,
} from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { cn } from '@/lib/cn';
import { count, dateTime, describeActivity, timeAgo } from './format';

/** Page title, one line of context, and the page's main actions. */
export function AdminHeader({
  title,
  description,
  actions,
  leading,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  leading?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {leading}
        <h1 className="font-display text-title sm:text-headline font-semibold">{title}</h1>
        {description !== undefined && (
          <p className="text-small text-ink-muted mt-1 max-w-[60ch]">{description}</p>
        )}
      </div>
      {actions !== undefined && (
        <div className="flex flex-wrap items-center gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">{actions}</div>
      )}
    </header>
  );
}

/** A titled card. `flush` lets lists run edge to edge. */
export function Panel({
  title,
  note,
  icon,
  aside,
  flush = false,
  className,
  children,
}: {
  title: string;
  note?: ReactNode;
  icon?: ReactNode;
  aside?: ReactNode;
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card padding="none" className={cn('flex min-w-0 flex-col', className)}>
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 sm:px-5">
        <div className="flex min-w-0 items-start gap-3">
          {icon !== undefined && (
            <span
              aria-hidden="true"
              className="bg-accent-soft text-accent grid size-8 shrink-0 place-items-center rounded-lg [&_svg]:size-4"
            >
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <h2 className="leading-tight font-semibold">{title}</h2>
            {note !== undefined && <p className="text-caption text-ink-muted mt-0.5">{note}</p>}
          </div>
        </div>
        {aside}
      </div>
      <div className={flush ? 'pb-1' : 'px-4 pb-4 sm:px-5 sm:pb-5'}>{children}</div>
    </Card>
  );
}

export interface Kpi {
  label: string;
  value: number | string;
  note?: string;
  icon: ReactNode;
  to?: string;
  tone?: 'attention';
}

/** Headline figures. Two across on phones, four on wide screens; linked figures open their page. */
export function KpiStrip({ items }: { items: Kpi[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((k) => {
        const body = (
          <>
            <div className="flex items-center justify-between gap-2">
              <p className="text-small text-ink-muted truncate">{k.label}</p>
              <span
                aria-hidden="true"
                className={cn(
                  'grid size-7 shrink-0 place-items-center rounded-full [&_svg]:size-3.5',
                  k.tone === 'attention'
                    ? 'bg-pending-soft text-pending'
                    : 'bg-surface-sunken text-ink-muted',
                )}
              >
                {k.icon}
              </span>
            </div>
            <p className="font-display mt-2 text-[1.6rem] leading-none font-semibold tabular-nums">
              {typeof k.value === 'number' ? count.format(k.value) : k.value}
            </p>
            {k.note !== undefined && <p className="text-caption text-ink-muted mt-1.5 truncate">{k.note}</p>}
          </>
        );
        const shell = 'rounded-card bg-surface border-line block min-w-0 border p-4';
        return k.to ? (
          <Link
            key={k.label}
            to={k.to}
            className={cn(shell, 'hover:border-line-strong focus-visible:outline-accent transition-colors')}
          >
            {body}
          </Link>
        ) : (
          <div key={k.label} className={shell}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

const activityIcon: Record<string, ReactNode> = {
  group_created: <FolderPlus />,
  group_request_reviewed: <BadgeCheck />,
  group_status_changed: <ShieldAlert />,
  group_note_updated: <StickyNote />,
  moderator_invited: <MailPlus />,
  password_changed: <KeyRound />,
};

/** The audit trail as a timeline: what happened, in words, and when. */
export function ActivityTimeline({
  items,
  empty = 'Nothing has happened yet.',
}: {
  items: { at: string; action: string; after: Record<string, unknown> | null }[];
  empty?: string;
}) {
  if (items.length === 0) return <p className="text-small text-ink-muted px-4 pb-4 sm:px-5">{empty}</p>;
  return (
    <ol className="px-4 sm:px-5">
      {items.map((item, i) => (
        <li key={`${item.at}-${String(i)}`} className="relative flex gap-3 pb-4 last:pb-3">
          {i < items.length - 1 && (
            <span aria-hidden="true" className="bg-line absolute top-8 bottom-0 left-[0.9375rem] w-px" />
          )}
          <span
            aria-hidden="true"
            className="bg-surface-sunken text-ink-muted relative grid size-[1.875rem] shrink-0 place-items-center rounded-full [&_svg]:size-3.5"
          >
            {activityIcon[item.action] ?? (item.action.includes('edit') ? <FilePen /> : <Activity />)}
          </span>
          <div className="min-w-0 flex-1 pt-1">
            <p className="text-small break-words">{describeActivity(item.action, item.after)}</p>
            <time
              dateTime={item.at}
              title={dateTime.format(new Date(item.at))}
              className="text-caption text-ink-muted"
            >
              {timeAgo(item.at)}
            </time>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** One row of the "Needs attention" list: what, why, and a link to deal with it. */
export function AttentionRow({
  icon,
  title,
  note,
  to,
  tone = 'pending',
}: {
  icon: ReactNode;
  title: string;
  note: string;
  to: string;
  tone?: 'pending' | 'owe';
}) {
  return (
    <li>
      <Link
        to={to}
        className="hover:bg-surface-sunken/70 focus-visible:outline-accent group flex items-center gap-3 px-4 py-3 transition-colors sm:px-5"
      >
        <span
          aria-hidden="true"
          className={cn(
            'grid size-8 shrink-0 place-items-center rounded-lg [&_svg]:size-4',
            tone === 'owe' ? 'bg-owe-soft text-owe' : 'bg-pending-soft text-pending',
          )}
        >
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-small block font-medium">{title}</span>
          <span className="text-caption text-ink-muted block truncate">{note}</span>
        </span>
        <ArrowRight
          className="text-ink-muted size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </Link>
    </li>
  );
}
