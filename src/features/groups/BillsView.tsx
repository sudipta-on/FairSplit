import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { StaffPage, StaffPageHeader } from '@/features/staff/StaffShell';
import { currentMonth } from './api';
import { BillPanel } from './BillSheet';
import { GroupPicker } from './GroupPicker';
import { useDashboard, useGroupScope, useMonthParam } from './scope';

/**
 * A member's own bills, month by month: Pay now, the UPI code, and sharing. Members see the bills their
 * moderator generated; a moderator opening this page sees the live draft.
 */
export function BillsView() {
  const { group, isModerator } = useGroupScope();
  const dashboard = useDashboard(group.id, currentMonth());
  const [month, setMonth] = useMonthParam();
  const me = dashboard.data?.members.find((m) => m.id === dashboard.data.me.memberId);

  return (
    <StaffPage>
      <StaffPageHeader title="My bills" description={group.name} actions={<GroupPicker />} />
      {dashboard.isPending ? (
        <Skeleton className="rounded-card h-96" />
      ) : dashboard.isError || !me ? (
        <Card padding="lg">
          <p className="font-medium">Couldn&apos;t load your bill.</p>
          <Button className="mt-4" variant="secondary" onClick={() => void dashboard.refetch()}>
            Try again
          </Button>
        </Card>
      ) : (
        <div className="mx-auto w-full max-w-5xl">
          <BillPanel
            key={`${me.id}-${month}`}
            member={me}
            month={month}
            setMonth={setMonth}
            source={isModerator ? 'live' : 'published'}
            pay="live"
          />
        </div>
      )}
    </StaffPage>
  );
}
