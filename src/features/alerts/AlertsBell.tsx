/**
 * The bell in the workspace header and sidebar. It opens on the unread alerts only; an alert stays
 * unread until it is opened or marked read. "See all alerts" adds the ones read in the last 7 days
 * (older read alerts are kept on the server but not shown). Moderators answer reimbursement
 * requests from here: "Add as expense" opens the expense form already filled in; "Decline" asks
 * for a reason. Bill alerts open the bill.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  BellOff,
  Check,
  CheckCheck,
  FileText,
  HandCoins,
  History,
  Receipt,
  Wallet,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import { useAlerts } from './useAlerts';
import { formatPaise } from '@/lib/money';
import {
  alertKeys,
  markAlertsRead,
  resolveReimbursement,
  type Alert,
  type AlertKind,
} from '@/features/groups/api';

const timeFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

const SEEN_KEY = 'fairsplit:alerts-announced';

export function AlertsBell({
  workspace,
  className,
}: {
  workspace: 'admin' | 'moderator' | 'member';
  className?: string;
}) {
  const alerts = useAlerts();
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const unread = alerts.data?.unread ?? 0;

  // Once per browser session, say when there are new alerts waiting.
  useEffect(() => {
    if (unread === 0) return;
    try {
      if (sessionStorage.getItem(SEEN_KEY) === '1') return;
      sessionStorage.setItem(SEEN_KEY, '1');
    } catch {
      return;
    }
    toast(
      unread === 1 ? 'You have a new alert' : `You have ${String(unread)} new alerts`,
      'info',
      'Open the bell at the top to see them.',
    );
  }, [unread]);

  return (
    <>
      <button
        type="button"
        aria-label={unread > 0 ? `Alerts, ${String(unread)} new` : 'Alerts'}
        title="Alerts"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setShowAll(false);
          setOpen(true);
        }}
        className={cn(
          'text-ink-muted hover:bg-surface-sunken hover:text-ink focus-visible:outline-accent relative inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2',
          className,
        )}
      >
        <Bell className="size-5" aria-hidden="true" />
        {unread > 0 && (
          <span className="bg-owe ring-surface tabular absolute top-1 right-1 grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10px] leading-none font-bold text-white ring-2">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={showAll ? 'All alerts' : 'New alerts'}
        description={
          showAll
            ? 'Unread alerts, and the ones you read in the last 7 days.'
            : 'Alerts you haven’t read yet. They stay here until you open them.'
        }
      >
        <AlertsList
          workspace={workspace}
          showAll={showAll}
          onShowAll={setShowAll}
          onNavigate={() => {
            setOpen(false);
          }}
        />
      </Sheet>
    </>
  );
}

function AlertsList({
  workspace,
  showAll,
  onShowAll,
  onNavigate,
}: {
  workspace: 'admin' | 'moderator' | 'member';
  showAll: boolean;
  onShowAll: (all: boolean) => void;
  onNavigate: () => void;
}) {
  const queryClient = useQueryClient();
  const alerts = useAlerts();
  const markAll = useMutation({
    mutationFn: () => markAlertsRead(null),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: alertKeys.mine }),
  });

  if (alerts.isPending) return <Skeleton className="rounded-card h-64" />;
  if (alerts.isError)
    return (
      <div>
        <p className="font-medium">Couldn&apos;t load your alerts.</p>
        <Button className="mt-4" variant="secondary" onClick={() => void alerts.refetch()}>
          Try again
        </Button>
      </div>
    );

  const unread = alerts.data.items.filter((a) => !a.read);
  const read = alerts.data.items.filter((a) => a.read);
  const item = (a: Alert) => (
    <AlertItem key={a.id} alert={a} canAnswer={workspace === 'moderator'} onNavigate={onNavigate} />
  );

  return (
    <div className="flex flex-col gap-4">
      {unread.length > 0 && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-small text-ink-muted">
            {unread.length === 1 ? '1 unread alert' : `${String(unread.length)} unread alerts`}
          </p>
          <Button
            size="sm"
            variant="ghost"
            leadingIcon={<CheckCheck className="size-4" />}
            loading={markAll.isPending}
            onClick={() => {
              markAll.mutate();
            }}
          >
            Mark all as read
          </Button>
        </div>
      )}

      {unread.length === 0 ? (
        !showAll && (
          <EmptyState
            icon={<BellOff />}
            title="You’re all caught up"
            description={
              workspace === 'moderator'
                ? 'New requests from members to be paid back will show up here.'
                : 'New bills, recorded payments and answers to your requests will show up here.'
            }
          />
        )
      ) : (
        <ul className="flex flex-col gap-2">{unread.map(item)}</ul>
      )}

      {showAll ? (
        <section aria-label="Read in the last 7 days" className="flex flex-col gap-2">
          <h3 className="text-caption text-ink-muted mt-1 flex items-center gap-1.5 font-medium">
            <History className="size-3.5" aria-hidden="true" />
            Read in the last 7 days
          </h3>
          {read.length === 0 ? (
            <p className="text-small text-ink-muted">Nothing read in the last 7 days.</p>
          ) : (
            <ul className="flex flex-col gap-2">{read.map(item)}</ul>
          )}
        </section>
      ) : (
        <Button
          variant="secondary"
          className="self-start"
          leadingIcon={<History className="size-4" />}
          onClick={() => {
            onShowAll(true);
          }}
        >
          See all alerts{read.length > 0 ? ` (${String(read.length)} read)` : ''}
        </Button>
      )}
      {showAll && (
        <Button
          variant="ghost"
          className="self-start"
          onClick={() => {
            onShowAll(false);
          }}
        >
          Back to new alerts
        </Button>
      )}
    </div>
  );
}

const kindIcon: Record<AlertKind, ReactNode> = {
  reimbursement_request: <HandCoins className="size-4" aria-hidden="true" />,
  reimbursement_update: <Receipt className="size-4" aria-hidden="true" />,
  payment_recorded: <Wallet className="size-4" aria-hidden="true" />,
  bill_ready: <FileText className="size-4" aria-hidden="true" />,
};

function AlertItem({
  alert,
  canAnswer,
  onNavigate,
}: {
  alert: Alert;
  canAnswer: boolean;
  onNavigate: () => void;
}) {
  const fresh = !alert.read;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | undefined>();
  const request = alert.request;

  const decline = useMutation({
    mutationFn: () => resolveReimbursement(request?.id ?? '', 'declined', reason),
    onSuccess: async () => {
      setDeclining(false);
      await queryClient.invalidateQueries({ queryKey: alertKeys.mine });
      toast('Request declined', 'success', 'They see your reason in their alerts.');
    },
    onError: (error) => {
      toast("Request wasn't declined", 'error', error.message);
    },
  });

  const markRead = useMutation({
    mutationFn: () => markAlertsRead([alert.id]),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: alertKeys.mine }),
  });
  const read = () => {
    if (!alert.read) markRead.mutate();
  };

  const openBill = () => {
    if (alert.groupId === null) return;
    read();
    onNavigate();
    const month = alert.month ?? '';
    void navigate(
      `${canAnswer ? '/moderator' : '/me'}/g/${alert.groupId}/bills${month ? `?month=${month}` : ''}`,
    );
  };

  const addAsExpense = () => {
    if (!request || alert.groupId === null) return;
    read();
    const month = `${request.spentOn.slice(0, 7)}-01`;
    onNavigate();
    void navigate(`/moderator/g/${alert.groupId}?month=${month}&reimburse=${request.id}`);
  };

  return (
    <li
      className={cn('rounded-card border p-3.5', fresh ? 'border-accent bg-accent-soft/40' : 'border-line')}
    >
      <div className="flex items-start gap-3">
        <span className="bg-surface-sunken text-ink-muted mt-0.5 grid size-8 shrink-0 place-items-center rounded-full">
          {kindIcon[alert.kind]}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1 font-medium">{alert.title}</p>
            {fresh && (
              <button
                type="button"
                onClick={read}
                disabled={markRead.isPending}
                className="text-caption text-accent hover:bg-accent-soft -mt-0.5 -mr-1 inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 font-medium transition-colors"
              >
                <Check className="size-3.5" aria-hidden="true" />
                Mark read
              </button>
            )}
          </div>
          {alert.body !== null && (
            <p className="text-small text-ink-muted mt-0.5 break-words">{alert.body}</p>
          )}
          <p className="text-caption text-ink-subtle mt-1">
            {alert.groupName !== null ? `${alert.groupName}, ` : ''}
            {timeFormat.format(new Date(alert.createdAt))}
          </p>
          {alert.kind === 'bill_ready' && alert.groupId !== null && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button size="sm" leadingIcon={<FileText className="size-3.5" />} onClick={openBill}>
                View bill
              </Button>
            </div>
          )}
          {request && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {request.status === 'open' ? (
                canAnswer ? (
                  !declining && (
                    <>
                      <Button size="sm" onClick={addAsExpense}>
                        Add as expense
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setDeclining(true);
                        }}
                      >
                        Decline
                      </Button>
                    </>
                  )
                ) : (
                  <Badge tone="pending">Waiting for the moderator</Badge>
                )
              ) : (
                <Badge tone={request.status === 'added' ? 'receive' : 'neutral'}>
                  {request.status === 'added' ? `Added, ${formatPaise(request.amount)}` : 'Declined'}
                </Badge>
              )}
            </div>
          )}
          {declining && (
            <form
              noValidate
              className="mt-3 flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (reason.trim().length < 3) {
                  setReasonError('Say why, in a few words.');
                  return;
                }
                setReasonError(undefined);
                decline.mutate();
              }}
            >
              <Input
                label="Reason for declining"
                maxLength={300}
                value={reason}
                error={reasonError}
                onChange={(event) => {
                  setReason(event.target.value);
                }}
              />
              <div className="flex gap-2">
                <Button size="sm" type="submit" loading={decline.isPending}>
                  Decline request
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  type="button"
                  onClick={() => {
                    setDeclining(false);
                  }}
                >
                  Keep it open
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </li>
  );
}
