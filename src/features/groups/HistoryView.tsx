import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, ChevronRight, History } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import { formatPaise } from '@/lib/money';
import { StaffPage, StaffPageHeader } from '@/features/staff/StaffShell';
import { currentMonth, fetchHistory, groupKeys, monthLabel, setMonthClosed, type HistoryMonth } from './api';
import { GroupPicker } from './GroupPicker';
import { useGroupScope } from './scope';

const closedFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Kolkata',
});

export function HistoryView() {
  const { group, isModerator, groupPath } = useGroupScope();
  const history = useQuery({ queryKey: groupKeys.history(group.id), queryFn: () => fetchHistory(group.id) });
  const writable = isModerator && group.status === 'active';

  return (
    <StaffPage>
      <StaffPageHeader
        title="History"
        description={
          isModerator
            ? 'Every month with expenses. Close a finished month to archive it: it stays here, read-only.'
            : 'Every month with expenses. Open one to see its bills.'
        }
        actions={<GroupPicker />}
      />
      {history.isPending ? (
        <Skeleton className="rounded-card h-64" />
      ) : history.isError ? (
        <Card padding="lg">
          <p className="font-medium">Couldn&apos;t load the history.</p>
          <Button className="mt-4" variant="secondary" onClick={() => void history.refetch()}>
            Try again
          </Button>
        </Card>
      ) : history.data.length === 0 ? (
        <Card padding="none">
          <EmptyState
            icon={<History />}
            title="No months yet"
            description="Once expenses are added, each month shows up here with its total."
          />
        </Card>
      ) : (
        <Card padding="none">
          <ul className="divide-line divide-y">
            {history.data.map((row) => (
              <MonthRow
                key={row.month}
                row={row}
                href={`${groupPath()}${row.month === currentMonth() ? '' : `?month=${row.month}`}`}
                canClose={writable}
                groupId={group.id}
              />
            ))}
          </ul>
        </Card>
      )}
    </StaffPage>
  );
}

function MonthRow({
  row,
  href,
  canClose,
  groupId,
}: {
  row: HistoryMonth;
  href: string;
  canClose: boolean;
  groupId: string;
}) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const closed = row.closedAt !== null;
  const isFuture = row.month > currentMonth();

  const toggle = useMutation({
    mutationFn: () => setMonthClosed(groupId, row.month, !closed),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: groupKeys.all });
      toast(
        closed ? `${monthLabel(row.month)} reopened` : `${monthLabel(row.month)} closed`,
        'success',
        closed ? 'Its expenses can be changed again.' : 'It’s archived and read-only now.',
      );
      setConfirming(false);
    },
    onError: (error) => {
      toast(closed ? "Month wasn't reopened" : "Month wasn't closed", 'error', error.message);
    },
  });

  return (
    <li className="flex flex-col gap-3 px-4 py-3.5 md:flex-row md:items-center md:px-5">
      <Link to={href} className="group flex min-w-0 flex-1 items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 font-medium">
            {monthLabel(row.month)}
            {closed ? (
              <Badge tone="neutral" icon={<Archive />}>
                Closed {row.closedAt ? closedFormat.format(new Date(row.closedAt)) : ''}
              </Badge>
            ) : row.month === currentMonth() ? (
              <Badge tone="accent">This month</Badge>
            ) : null}
          </span>
          <span className="text-small text-ink-muted mt-0.5 block">
            {row.count} {row.count === 1 ? 'expense' : 'expenses'}, your share {formatPaise(row.myShare)}
          </span>
        </span>
        <span className="tabular font-semibold">{formatPaise(row.total)}</span>
        <ChevronRight className="text-ink-subtle group-hover:text-ink size-5" aria-hidden="true" />
      </Link>
      {canClose && !isFuture && (
        <div className="flex shrink-0 gap-2 md:w-auto">
          {confirming ? (
            <>
              <Button
                size="sm"
                loading={toggle.isPending}
                onClick={() => {
                  toggle.mutate();
                }}
              >
                {closed ? 'Reopen' : 'Close month'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setConfirming(false);
                }}
              >
                Cancel
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={closed ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
              onClick={() => {
                setConfirming(true);
              }}
            >
              {closed ? 'Reopen' : 'Close month'}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
