import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CircleCheck,
  Eye,
  Inbox,
  MailWarning,
  Monitor,
  Plus,
  ShieldAlert,
  Smartphone,
  Tablet,
  UserRoundX,
  UsersRound,
  Activity,
} from 'lucide-react';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Segmented } from '@/components/ui/Segmented';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import { StaffPage } from '@/features/staff/StaffShell';
import { fetchDashboard, fetchEmailStatus, fetchGroups, type Dashboard } from './api';
import { CreateGroupSheet } from './CreateGroupSheet';
import { count, shortDay } from './format';
import { ActivityTimeline, AdminHeader, AttentionRow, KpiStrip, Panel } from './ui';

/**
 * Daily visitors or page views for the last 14 days. One series, so no legend; hover shows the exact
 * value and a visually hidden table carries the same numbers for screen readers.
 */
function VisitsChart({ daily }: { daily: Dashboard['daily'] }) {
  const [metric, setMetric] = useState<'visitors' | 'views'>('visitors');
  const [active, setActive] = useState<number | null>(null);
  const values = daily.map((d) => d[metric]);
  const max = Math.max(1, ...values);
  // A round top value for the single gridline label.
  const step = max <= 5 ? 5 : max <= 10 ? 10 : Math.ceil(max / 10) * 10;
  const total = values.reduce((sum, v) => sum + v, 0);
  const label = metric === 'visitors' ? 'Visitors' : 'Page views';
  const point = active !== null ? daily[active] : undefined;

  return (
    <Card padding="none">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 sm:px-5">
        <div>
          <h2 className="leading-tight font-semibold">Traffic, last 14 days</h2>
          <p className="text-small text-ink-muted">
            {count.format(total)} {label.toLowerCase()} in total
          </p>
        </div>
        <Segmented
          label="Chart metric"
          value={metric}
          onChange={setMetric}
          options={[
            { value: 'visitors', label: 'Visitors' },
            { value: 'views', label: 'Page views' },
          ]}
        />
      </div>
      <div className="relative px-4 pt-6 pb-4 sm:px-5">
        <div className="relative h-44" aria-hidden="true">
          {/* recessive gridlines: top value and midpoint */}
          {[1, 0.5].map((f) => (
            <div
              key={f}
              className="border-line absolute inset-x-0 border-t border-dashed"
              style={{ bottom: `${String(f * 100)}%` }}
            >
              <span className="text-caption text-ink-muted bg-surface absolute -top-2.5 right-0 pl-1.5 tabular-nums">
                {count.format(Math.round(step * f))}
              </span>
            </div>
          ))}
          <div className="border-line-strong absolute inset-x-0 bottom-0 border-t" />
          <div
            className="absolute inset-0 right-8 flex items-end gap-[2px]"
            onMouseLeave={() => {
              setActive(null);
            }}
          >
            {daily.map((d, i) => (
              <div
                key={d.day}
                className="flex h-full flex-1 items-end"
                onMouseEnter={() => {
                  setActive(i);
                }}
              >
                <div
                  className={cn(
                    'bg-chart-1 w-full rounded-t-[4px] transition-opacity',
                    active !== null && active !== i && 'opacity-45',
                  )}
                  style={{ height: `${String(Math.max(d[metric] > 0 ? 2 : 0, (d[metric] / step) * 100))}%` }}
                />
              </div>
            ))}
          </div>
          {point !== undefined && active !== null && (
            <div
              className="bg-ink text-canvas text-caption shadow-float pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-md px-2.5 py-1.5 whitespace-nowrap"
              style={{
                left: `calc(${String(((active + 0.5) / daily.length) * 100)}% - ${String(((active + 0.5) / daily.length) * 2)}rem)`,
              }}
            >
              <span className="font-semibold tabular-nums">{count.format(point[metric])}</span>{' '}
              {label.toLowerCase()}, {shortDay.format(new Date(point.day))}
            </div>
          )}
        </div>
        <div className="text-caption text-ink-muted mt-2 flex justify-between pr-8" aria-hidden="true">
          {daily
            .filter((_, i) => i % 3 === 0 || i === daily.length - 1)
            .map((d) => (
              <span key={d.day}>{shortDay.format(new Date(d.day))}</span>
            ))}
        </div>
        {/* A table ignores overflow, so the wrapper hides it: a bare sr-only table widens phones. */}
        <div className="sr-only">
          <table>
            <caption>{label} per day, last 14 days</caption>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Visitors</th>
                <th scope="col">Page views</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((d) => (
                <tr key={d.day}>
                  <th scope="row">{shortDay.format(new Date(d.day))}</th>
                  <td>{d.visitors}</td>
                  <td>{d.views}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  );
}

function Meter({ rows }: { rows: { label: ReactNode; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <p className="text-small text-ink-muted">No visits recorded yet.</p>;
  return (
    <ul className="flex flex-col gap-2.5">
      {rows.map((row, i) => (
        <li key={i} className="text-small">
          <div className="flex items-center justify-between gap-3">
            <span className="min-w-0 truncate">{row.label}</span>
            <span className="text-ink-muted tabular-nums">{count.format(row.value)}</span>
          </div>
          <div className="bg-surface-sunken mt-1 h-1.5 overflow-hidden rounded-full">
            <div
              className="bg-chart-1 h-full rounded-full"
              style={{ width: `${String((row.value / max) * 100)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

const deviceIcon: Record<string, ReactNode> = {
  mobile: <Smartphone className="size-3.5" aria-hidden="true" />,
  tablet: <Tablet className="size-3.5" aria-hidden="true" />,
  desktop: <Monitor className="size-3.5" aria-hidden="true" />,
};

const pageName = (path: string) =>
  ({ '/': 'Home', '/demo': 'Sample group' })[path] ??
  (path.startsWith('/demo') ? `Sample group ${path.slice(5)}` : path);

type AudienceView = 'pages' | 'devices' | 'referrers';

/** Top pages, devices and referrers in one card, switched with a control so phones scroll less. */
function Audience({ data }: { data: Dashboard }) {
  const [view, setView] = useState<AudienceView>('pages');
  return (
    <Panel title="Audience" note="Last 30 days, anonymous" icon={<Eye />}>
      <Segmented
        label="Audience breakdown"
        value={view}
        onChange={setView}
        className="mb-4 flex w-full"
        options={[
          { value: 'pages', label: 'Pages' },
          { value: 'devices', label: 'Devices' },
          { value: 'referrers', label: 'Referrers' },
        ]}
      />
      {view === 'pages' ? (
        <Meter rows={data.top_pages.map((p) => ({ label: pageName(p.path), value: p.views }))} />
      ) : view === 'devices' ? (
        <Meter
          rows={data.devices.map((d) => ({
            label: (
              <span className="inline-flex items-center gap-1.5 capitalize">
                {deviceIcon[d.device]}
                {d.device}
              </span>
            ),
            value: d.visitors,
          }))}
        />
      ) : data.referrers.length === 0 ? (
        <p className="text-small text-ink-muted">Visitors so far came directly, without a referring site.</p>
      ) : (
        <Meter rows={data.referrers.map((r) => ({ label: r.host, value: r.visitors }))} />
      )}
    </Panel>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${count.format(n)} ${n === 1 ? one : many}`;

/** What an administrator should look at next, built from requests, groups and email. */
function NeedsAttention({ data }: { data: Dashboard }) {
  const groups = useQuery({ queryKey: ['admin', 'groups'], queryFn: fetchGroups });
  const email = useQuery({ queryKey: ['admin', 'email'], queryFn: fetchEmailStatus });
  const list = groups.data ?? [];
  const invited = list.filter((g) => g.status === 'active' && g.moderator_status === 'invited');
  const noModerator = list.filter((g) => g.status === 'active' && g.moderator_name === null);
  const suspended = list.filter((g) => g.status === 'suspended');
  const failed = email.data?.failed ?? 0;
  const names = (rows: { name: string }[]) =>
    rows
      .slice(0, 2)
      .map((g) => g.name)
      .join(', ') + (rows.length > 2 ? ` and ${String(rows.length - 2)} more` : '');

  const rows = [
    data.requests_pending > 0 && (
      <AttentionRow
        key="requests"
        icon={<Inbox />}
        title={`${plural(data.requests_pending, 'group request')} to review`}
        note="Approve, ask for more, or decline. The requester gets an email."
        to="/admin/requests"
      />
    ),
    failed > 0 && (
      <AttentionRow
        key="email"
        tone="owe"
        icon={<MailWarning />}
        title={`${plural(failed, 'email')} failing to send`}
        note="They retry automatically. Check the email setup."
        to="/admin/email"
      />
    ),
    noModerator.length > 0 && (
      <AttentionRow
        key="nomod"
        tone="owe"
        icon={<UserRoundX />}
        title={`${plural(noModerator.length, 'group')} without a moderator`}
        note={names(noModerator)}
        to="/admin/groups?filter=attention"
      />
    ),
    invited.length > 0 && (
      <AttentionRow
        key="invited"
        icon={<UsersRound />}
        title={`${plural(invited.length, 'moderator invite')} not accepted yet`}
        note={names(invited)}
        to="/admin/groups?filter=attention"
      />
    ),
    suspended.length > 0 && (
      <AttentionRow
        key="suspended"
        icon={<ShieldAlert />}
        title={`${plural(suspended.length, 'group')} suspended`}
        note={names(suspended)}
        to="/admin/groups?filter=suspended"
      />
    ),
  ].filter(Boolean);

  const loading = groups.isPending || email.isPending;
  return (
    <Panel
      title="Needs attention"
      note={
        loading ? 'Checking…' : rows.length === 0 ? 'Nothing waiting on you' : plural(rows.length, 'item')
      }
      icon={<ShieldAlert />}
      flush
    >
      {loading ? (
        <div className="flex flex-col gap-2 px-4 pb-4 sm:px-5">
          <Skeleton className="h-11" />
          <Skeleton className="h-11" />
        </div>
      ) : rows.length === 0 ? (
        <p className="text-small text-receive flex items-center gap-2 px-4 pb-4 sm:px-5">
          <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
          All clear. New requests and problems show up here.
        </p>
      ) : (
        <ul className="divide-line divide-y">{rows}</ul>
      )}
    </Panel>
  );
}

const today = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

export function OverviewView() {
  const [createOpen, setCreateOpen] = useState(false);
  const dashboard = useQuery({
    queryKey: ['admin', 'dashboard'],
    queryFn: fetchDashboard,
    refetchInterval: 60_000,
  });
  const data = dashboard.data;

  return (
    <StaffPage>
      <AdminHeader
        title="Overview"
        description={`${today.format(new Date())}. Groups, requests and anonymous site traffic.`}
        actions={
          <Button
            leadingIcon={<Plus className="size-4" />}
            onClick={() => {
              setCreateOpen(true);
            }}
          >
            Create group
          </Button>
        }
      />

      {dashboard.isError ? (
        <Card padding="lg">
          <p className="font-medium">Couldn&apos;t load the dashboard.</p>
          <p className="text-small text-ink-muted mt-1">{dashboard.error.message}</p>
          <Button className="mt-4" variant="secondary" onClick={() => void dashboard.refetch()}>
            Try again
          </Button>
        </Card>
      ) : !data ? (
        <div className="grid gap-4" aria-busy="true">
          <span role="status" className="sr-only">
            Loading dashboard
          </span>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="rounded-card h-28" />
            ))}
          </div>
          <Skeleton className="rounded-card h-64" />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <KpiStrip
            items={[
              {
                label: 'Open requests',
                value: data.requests_pending,
                note: `${count.format(data.requests_total)} received in total`,
                icon: <Inbox />,
                to: '/admin/requests',
                ...(data.requests_pending > 0 ? { tone: 'attention' as const } : {}),
              },
              {
                label: 'Active groups',
                value: data.groups_active,
                note: `${count.format(data.members_total)} members in ${count.format(data.groups_total)} groups`,
                icon: <UsersRound />,
                to: '/admin/groups',
              },
              {
                label: 'Visitors today',
                value: data.visitors_today,
                note: `${count.format(data.visitors_7d)} this week`,
                icon: <Activity />,
              },
              {
                label: 'Page views',
                value: data.page_views_30d,
                note: `${count.format(data.visitors_30d)} visitors in 30 days`,
                icon: <Eye />,
              },
            ]}
          />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 [&>*]:min-w-0">
            <div className="flex flex-col gap-5 lg:col-span-2">
              <VisitsChart daily={data.daily} />
              <div className="hidden lg:block">
                <RecentActivity data={data} />
              </div>
            </div>
            <div className="order-first flex flex-col gap-5 lg:order-none">
              <NeedsAttention data={data} />
              <Audience data={data} />
            </div>
            <div className="lg:hidden">
              <RecentActivity data={data} />
            </div>
          </div>
        </div>
      )}
      <CreateGroupSheet open={createOpen} onOpenChange={setCreateOpen} />
    </StaffPage>
  );
}

function RecentActivity({ data }: { data: Dashboard }) {
  return (
    <Panel
      title="Recent activity"
      note="The latest changes across every group"
      icon={<Activity />}
      flush
      aside={
        <Link to="/admin/groups" className={cn(buttonClasses({ variant: 'ghost', size: 'sm' }), 'gap-1')}>
          Groups <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      }
    >
      <ActivityTimeline items={data.recent_activity} />
    </Panel>
  );
}
