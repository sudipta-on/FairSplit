import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import type { PayMode } from '@/features/bills/BillActions';
import { BillWorkspace } from '@/features/bills/BillWorkspace';
import { FileClock } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  createBillLink,
  currentMonth,
  fetchBill,
  fetchPublishedBill,
  monthLabel,
  shiftMonth,
  type Member,
} from './api';
import { liveBillKey, publishedBillKey, useBillRun } from './billKeys';
import { BillRunNote, GenerateBillsButton } from './GenerateBills';
import { useGroupScope } from './scope';

const billUrl = (token: string) => `${window.location.origin}/bill/${token}`;

/**
 * A member's bill in a sheet. With `people`, arrows step to the previous or next person without
 * closing, keeping the month. `source` "live" is the moderator's draft, worked out now;
 * "published" is what the member sees: the latest bill the moderator generated.
 */
export function BillSheet({
  member,
  initialMonth,
  onClose,
  people,
  source = 'live',
  pay = 'off',
}: {
  member: Member | null;
  initialMonth: string;
  onClose: () => void;
  people?: Member[] | undefined;
  source?: BillSource;
  /** "live" when the person viewing is the one the bill is for. */
  pay?: PayMode;
}) {
  const [opened, setOpened] = useState(member);
  const [shown, setShown] = useState(member);
  const [month, setMonth] = useState(initialMonth);
  if (member && member !== opened) {
    setOpened(member);
    setShown(member);
    setMonth(initialMonth);
  }
  return (
    <Sheet
      open={member !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Bill"
      {...(shown ? { description: `${shown.name}, ${monthLabel(month)}` } : {})}
    >
      {shown && (
        <div className="flex flex-col gap-4">
          {people !== undefined && people.length > 1 && (
            <PersonStepper people={people} currentId={shown.id} onChange={setShown} />
          )}
          <BillPanel
            key={`${shown.id}-${month}`}
            member={shown}
            month={month}
            setMonth={setMonth}
            source={source}
            pay={pay}
          />
        </div>
      )}
    </Sheet>
  );
}

/** Previous / next person, with who is shown and where they are in the list. */
export function PersonStepper({
  people,
  currentId,
  onChange,
}: {
  people: Member[];
  currentId: string;
  onChange: (member: Member) => void;
}) {
  const index = Math.max(
    0,
    people.findIndex((p) => p.id === currentId),
  );
  const current = people[index];
  const step = (delta: number) => {
    const next = people[(index + delta + people.length) % people.length];
    if (next) onChange(next);
  };
  if (!current) return null;
  return (
    <div className="bg-surface-sunken rounded-control flex items-center gap-2 p-1.5">
      <IconButton
        label="Previous person"
        icon={<ChevronLeft className="size-5" />}
        onClick={() => {
          step(-1);
        }}
      />
      <div className="flex min-w-0 flex-1 items-center justify-center gap-2" aria-live="polite">
        <Avatar name={current.name} avatarId={current.avatarId} size="sm" />
        <span className="truncate font-medium">{current.name}</span>
        <span className="text-caption text-ink-muted tabular shrink-0">
          {index + 1} of {people.length}
        </span>
      </div>
      <IconButton
        label="Next person"
        icon={<ChevronRight className="size-5" />}
        onClick={() => {
          step(1);
        }}
      />
    </div>
  );
}

export type BillSource = 'live' | 'published';

export function BillPanel({
  member,
  month,
  setMonth,
  source,
  pay,
}: {
  member: Member;
  month: string;
  setMonth: (month: string) => void;
  source: BillSource;
  pay: PayMode;
}) {
  const { group } = useGroupScope();
  const live = source === 'live';
  const bill = useQuery({
    queryKey: live ? liveBillKey(member.id, month) : publishedBillKey(member.id, month),
    queryFn: async () => {
      if (live) return { status: 'current' as const, bill: await fetchBill(member.id, month) };
      return fetchPublishedBill(member.id, month);
    },
  });
  const run = useBillRun(group.id, month, live);
  const nextAllowed = month < shiftMonth(currentMonth(), 1);
  const shown = bill.data?.bill ?? null;
  const canLink = live ? Boolean(run.data?.generatedAt) : bill.data?.status === 'current';

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-surface-sunken rounded-control flex items-center justify-between gap-2 p-1.5">
        <IconButton
          label="Previous month"
          icon={<ChevronLeft className="size-5" />}
          onClick={() => {
            setMonth(shiftMonth(month, -1));
          }}
        />
        <span className="font-display font-semibold" aria-live="polite">
          {monthLabel(month)}
        </span>
        <IconButton
          label="Next month"
          icon={<ChevronRight className="size-5" />}
          disabled={!nextAllowed}
          onClick={() => {
            setMonth(shiftMonth(month, 1));
          }}
        />
      </div>

      {live && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <BillRunNote run={run.data} className="flex-1" />
          {group.status === 'active' && (
            <GenerateBillsButton groupId={group.id} month={month} size="sm" className="shrink-0" />
          )}
        </div>
      )}

      {bill.isPending ? (
        <Skeleton className="rounded-card h-[32rem]" />
      ) : bill.isError ? (
        <div>
          <p className="font-medium">Couldn&apos;t load the bill.</p>
          <p className="text-small text-ink-muted mt-1">{bill.error.message}</p>
          <Button className="mt-4" variant="secondary" onClick={() => void bill.refetch()}>
            Try again
          </Button>
        </div>
      ) : shown === null ? (
        <EmptyState
          icon={<FileClock />}
          title="Bill not generated yet"
          description={`Your moderator hasn’t generated a bill for ${monthLabel(month)} or any month before it. You’ll get an alert when they do.`}
        />
      ) : (
        <>
          {bill.data.status === 'previous' && (
            <p className="text-small bg-pending-soft text-pending rounded-control px-3 py-2.5">
              The {monthLabel(month)} bill hasn’t been generated yet. This is your latest bill, for{' '}
              {monthLabel(shown.month)}.
            </p>
          )}
          {live && (
            <p className="text-caption text-ink-muted">
              Draft worked out from the records right now. Members see the bill you last generated.
            </p>
          )}
          <BillWorkspace
            bill={shown}
            pay={pay}
            getLink={async () =>
              canLink ? billUrl((await createBillLink(shown.memberId, shown.month)).token) : null
            }
            linkNote={
              canLink
                ? 'Share image and Copy text include a link that shows only this bill, to anyone who has it, for 60 days.'
                : live
                  ? 'Generate bills to add a link when you share. Until then the bill goes without one.'
                  : 'This is an earlier bill, so Share image and Copy text go without a link.'
            }
          />
        </>
      )}
    </div>
  );
}
