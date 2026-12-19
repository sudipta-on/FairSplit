import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Plus, Search, UsersRound } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import { StaffPage } from '@/features/staff/StaffShell';
import { fetchGroups, type GroupRow } from './api';
import { CreateGroupSheet } from './CreateGroupSheet';
import { count, dateOnly, groupLabel, groupTone, memberLabel, memberTone, modeLabel } from './format';
import { AdminHeader } from './ui';

type Filter = 'all' | 'active' | 'attention' | 'suspended' | 'archived';
const filters: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'attention', label: 'Needs a moderator' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'archived', label: 'Archived' },
];
/** Active groups whose moderator hasn't accepted, or that have none. */
const needsModerator = (g: GroupRow) =>
  g.status === 'active' && (g.moderator_name === null || g.moderator_status === 'invited');
const matchesFilter = (g: GroupRow, f: Filter) =>
  f === 'all' ? true : f === 'attention' ? needsModerator(g) : g.status === f;

function ModeratorLine({ g }: { g: GroupRow }) {
  if (g.moderator_name === null) return <span className="text-owe">No moderator</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span
        aria-hidden="true"
        className={cn(
          'size-1.5 shrink-0 rounded-full',
          g.moderator_status === 'active'
            ? 'bg-receive'
            : g.moderator_status === 'invited'
              ? 'bg-pending-fill'
              : 'bg-line-strong',
        )}
      />
      <span className="truncate">{g.moderator_name}</span>
      {g.moderator_status !== null && g.moderator_status !== 'active' && (
        <span className="text-ink-muted shrink-0">({memberLabel[g.moderator_status].toLowerCase()})</span>
      )}
    </span>
  );
}

export function GroupsView() {
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [params, setParams] = useSearchParams();
  const raw = params.get('filter');
  const filter: Filter = filters.some((f) => f.value === raw) ? (raw as Filter) : 'all';
  const setFilter = (next: Filter) => {
    setParams(
      (prev) => {
        const copy = new URLSearchParams(prev);
        if (next === 'all') copy.delete('filter');
        else copy.set('filter', next);
        return copy;
      },
      { replace: true },
    );
  };
  const groups = useQuery({ queryKey: ['admin', 'groups'], queryFn: fetchGroups });
  const all = groups.data ?? [];

  const needle = query.trim().toLowerCase();
  const shown = all.filter(
    (g) =>
      matchesFilter(g, filter) &&
      (needle === '' ||
        g.name.toLowerCase().includes(needle) ||
        g.code.toLowerCase().includes(needle) ||
        (g.moderator_name ?? '').toLowerCase().includes(needle) ||
        (g.moderator_email ?? '').toLowerCase().includes(needle)),
  );

  return (
    <StaffPage>
      <AdminHeader
        title="Groups"
        description={
          groups.data
            ? `${count.format(all.length)} groups, ${count.format(all.reduce((n, g) => n + g.member_count, 0))} members. Visible to administrators only.`
            : 'Every group on FairSplit. Visible to administrators only.'
        }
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

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="group"
          aria-label="Filter groups"
          className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0 lg:pb-0"
        >
          {filters.map((f) => {
            const n = all.filter((g) => matchesFilter(g, f.value)).length;
            const on = f.value === filter;
            return (
              <button
                key={f.value}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setFilter(f.value);
                }}
                className={cn(
                  'text-small inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 font-medium transition-colors',
                  on
                    ? 'border-ink bg-ink text-canvas'
                    : 'border-line-strong bg-surface text-ink-muted hover:text-ink',
                )}
              >
                {f.label}
                <span
                  className={cn(
                    'text-caption rounded-full px-1.5 tabular-nums',
                    on ? 'bg-canvas/20' : 'bg-surface-sunken',
                  )}
                >
                  {n}
                </span>
              </button>
            );
          })}
        </div>
        <label className="rounded-control border-line-strong bg-surface focus-within:border-accent focus-within:ring-accent-soft flex h-10 w-full items-center gap-2 border px-3 focus-within:ring-2 lg:max-w-xs">
          <Search className="text-ink-muted size-4" aria-hidden="true" />
          <span className="sr-only">Search groups</span>
          <input
            type="search"
            value={query}
            placeholder="Search name, code or moderator"
            onChange={(e) => {
              setQuery(e.target.value);
            }}
            className="text-small min-w-0 flex-1 bg-transparent outline-none"
          />
        </label>
      </div>

      {groups.isPending ? (
        <Skeleton className="rounded-card h-56" />
      ) : groups.isError ? (
        <Card padding="lg">
          <p className="font-medium">Couldn&apos;t load groups.</p>
          <Button className="mt-4" variant="secondary" onClick={() => void groups.refetch()}>
            Try again
          </Button>
        </Card>
      ) : shown.length === 0 ? (
        <Card padding="none">
          <EmptyState
            icon={<UsersRound />}
            title={needle || filter !== 'all' ? 'No matching groups' : 'No groups yet'}
            description={
              needle || filter !== 'all'
                ? 'Try another filter, name, code or email.'
                : 'Create a group yourself, or approve a request from the home page.'
            }
          />
        </Card>
      ) : (
        <>
          {/* Phones: one card per group. */}
          <ul className="flex flex-col gap-3 md:hidden">
            {shown.map((g) => (
              <li key={g.id}>
                <Link
                  to={`/admin/groups/${g.id}`}
                  className="rounded-card bg-surface border-line focus-visible:outline-accent flex items-start gap-3 border p-4"
                >
                  <Avatar name={g.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 truncate font-medium">{g.name}</p>
                      <Badge tone={groupTone[g.status]}>{groupLabel[g.status]}</Badge>
                    </div>
                    <p className="text-caption text-ink-muted mt-0.5">
                      <span className="font-mono tracking-wide">{g.code}</span>, {g.member_count}{' '}
                      {g.member_count === 1 ? 'member' : 'members'},{' '}
                      {modeLabel[g.settlement_mode].toLowerCase()}
                    </p>
                    <p className="text-small mt-2 flex min-w-0">
                      <ModeratorLine g={g} />
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>

          {/* Wider screens: a table. */}
          <Card padding="none" className="hidden overflow-hidden md:block">
            <table className="w-full text-left">
              <thead className="text-caption text-ink-muted bg-surface-sunken/60 border-line border-b">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-medium">
                    Group
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Moderator
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Members
                  </th>
                  <th scope="col" className="hidden px-3 py-2.5 font-medium lg:table-cell">
                    Settles
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Status
                  </th>
                  <th scope="col" className="hidden px-3 py-2.5 font-medium lg:table-cell">
                    Created
                  </th>
                  <th scope="col" className="w-10">
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((g) => (
                  <tr
                    key={g.id}
                    className="border-line hover:bg-surface-sunken/50 relative border-b last:border-0"
                  >
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={g.name} size="sm" />
                        <div className="min-w-0">
                          <Link
                            to={`/admin/groups/${g.id}`}
                            className="font-medium after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-[-2px] focus-visible:after:outline-[var(--accent)]"
                          >
                            {g.name}
                          </Link>
                          <p className="text-caption text-ink-muted font-mono tracking-wide">{g.code}</p>
                        </div>
                      </div>
                    </td>
                    <td className="max-w-[16rem] px-3 py-3">
                      <p className="text-small flex min-w-0">
                        <ModeratorLine g={g} />
                      </p>
                      {g.moderator_email !== null && (
                        <p className="text-caption text-ink-muted truncate">{g.moderator_email}</p>
                      )}
                    </td>
                    <td className="text-small text-ink-muted px-3 text-right tabular-nums">
                      {g.member_count}
                    </td>
                    <td className="text-small text-ink-muted hidden px-3 lg:table-cell">
                      {modeLabel[g.settlement_mode]}
                    </td>
                    <td className="px-3">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge tone={groupTone[g.status]}>{groupLabel[g.status]}</Badge>
                        {g.moderator_status === 'invited' && (
                          <Badge tone={memberTone.invited}>Invite pending</Badge>
                        )}
                      </div>
                    </td>
                    <td className="text-small text-ink-muted hidden px-3 lg:table-cell">
                      {dateOnly.format(new Date(g.created_at))}
                    </td>
                    <td className="text-ink-muted pr-4">
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
      <CreateGroupSheet open={createOpen} onOpenChange={setCreateOpen} />
    </StaffPage>
  );
}
