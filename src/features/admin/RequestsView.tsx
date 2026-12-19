import { useState, type SyntheticEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Inbox, MessageSquareText, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import { StaffPage } from '@/features/staff/StaffShell';
import { AdminHeader } from './ui';
import { describeMail, fetchRequests, reviewRequest, sendQueuedMail, type GroupRequestRow } from './api';
import { CreateGroupSheet, type CreateGroupPrefill } from './CreateGroupSheet';
import { dateTime, requestLabel, requestTone, timeAgo } from './format';

type Decision = { request: GroupRequestRow; status: 'needs_info' | 'rejected' };

function DecisionForm({ decision, onDone }: { decision: Decision; onDone: () => void }) {
  const queryClient = useQueryClient();
  const asking = decision.status === 'needs_info';
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | undefined>();

  const save = useMutation({
    mutationFn: async () => {
      await reviewRequest(decision.request.id, decision.status, note.trim() || null);
      // The database queued an email to the requester; try to send it now.
      return sendQueuedMail().catch(() => null);
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
      toast(asking ? 'Asked for more information' : 'Request declined', 'success');
      if (result) {
        const mail = describeMail(result.mail);
        if (mail.tone !== 'success') toast(mail.title, mail.tone, mail.detail);
      }
      onDone();
    },
    onError: (e) => {
      toast("Request wasn't updated", 'error', e.message);
    },
  });

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (asking && note.trim().length < 3) {
      setError('Write the question the requester should answer.');
      return;
    }
    setError(undefined);
    save.mutate();
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <p className="text-ink-muted">
        {decision.request.full_name} will get an email at {decision.request.email}
        {asking ? ' with your question. They can reply to it directly.' : ' saying the request was declined.'}
      </p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="decision-note" className="text-small font-medium">
          {asking ? 'Your question' : 'Reason (optional, included in the email)'}
        </label>
        <textarea
          id="decision-note"
          rows={4}
          maxLength={1000}
          value={note}
          aria-invalid={error !== undefined}
          aria-describedby={error !== undefined ? 'decision-note-error' : undefined}
          onChange={(e) => {
            setNote(e.target.value);
          }}
          className="rounded-control border-line-strong bg-surface text-body focus:border-accent focus:ring-accent-soft border px-3.5 py-2.5 outline-none focus:ring-2"
        />
        {error !== undefined && (
          <p id="decision-note-error" className="text-small text-owe">
            {error}
          </p>
        )}
      </div>
      <Button
        type="submit"
        size="lg"
        fullWidth
        variant={asking ? 'primary' : 'danger'}
        loading={save.isPending}
      >
        {asking ? 'Send question' : 'Decline request'}
      </Button>
    </form>
  );
}

function RequestCard({
  request,
  onApprove,
  onDecide,
}: {
  request: GroupRequestRow;
  onApprove: () => void;
  onDecide: (status: Decision['status']) => void;
}) {
  const open = request.status === 'pending' || request.status === 'needs_info';
  return (
    <Card padding="none">
      <div className="flex flex-col gap-3 p-4 sm:p-5 md:flex-row md:items-start md:gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-lead sm:text-title min-w-0 font-semibold break-words">
              {request.group_name}
            </h3>
            <Badge tone={requestTone[request.status]}>{requestLabel[request.status]}</Badge>
          </div>
          <p className="text-small text-ink-muted mt-1">
            From {request.full_name},{' '}
            <a href={`mailto:${request.email}`} className="text-accent underline-offset-4 hover:underline">
              {request.email}
            </a>
          </p>
          {request.message !== null ? (
            <blockquote className="border-line-strong text-small mt-3 border-l-2 pl-3 whitespace-pre-line">
              {request.message}
            </blockquote>
          ) : (
            <p className="text-small text-ink-muted mt-3">No message.</p>
          )}
          {request.admin_note !== null && request.admin_note !== '' && (
            <p className="text-small text-ink-muted mt-3">
              <span className="text-ink font-medium">Your note:</span> {request.admin_note}
            </p>
          )}
        </div>
        <div className="text-caption text-ink-muted order-first flex shrink-0 gap-2 md:order-none md:block md:text-right">
          <time dateTime={request.created_at} title={dateTime.format(new Date(request.created_at))}>
            {timeAgo(request.created_at)}
          </time>
          <p className="md:mt-0.5">Ref {request.id.slice(0, 8).toUpperCase()}</p>
        </div>
      </div>
      {open && (
        <div className="border-line bg-surface-sunken/50 grid grid-cols-2 gap-2 border-t px-4 py-3 sm:flex sm:flex-wrap sm:px-5 [&>button:first-child]:col-span-2">
          <Button size="sm" leadingIcon={<Check className="size-4" />} onClick={onApprove}>
            Approve and create group
          </Button>
          {request.status !== 'needs_info' && (
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<MessageSquareText className="size-4" />}
              onClick={() => {
                onDecide('needs_info');
              }}
            >
              Ask for more info
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            leadingIcon={<X className="size-4" />}
            onClick={() => {
              onDecide('rejected');
            }}
          >
            Decline
          </Button>
        </div>
      )}
    </Card>
  );
}

export function RequestsView() {
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [prefill, setPrefill] = useState<CreateGroupPrefill | undefined>();
  const [decision, setDecision] = useState<Decision | undefined>();
  const requests = useQuery({ queryKey: ['admin', 'requests'], queryFn: fetchRequests });

  const all = requests.data ?? [];
  const openRequests = all.filter((r) => r.status === 'pending' || r.status === 'needs_info');
  const shown = filter === 'open' ? openRequests : all;

  return (
    <StaffPage>
      <AdminHeader
        title="Group requests"
        description="Requests from the home page. Each decision emails the requester."
        actions={
          <Segmented
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'open', label: `Pending (${String(openRequests.length)})` },
              { value: 'all', label: `All (${String(all.length)})` },
            ]}
          />
        }
      />
      {requests.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <span role="status" className="sr-only">
            Loading requests
          </span>
          <Skeleton className="rounded-card h-36" />
          <Skeleton className="rounded-card h-36" />
        </div>
      ) : requests.isError ? (
        <Card padding="lg">
          <p className="font-medium">Couldn&apos;t load requests.</p>
          <Button className="mt-4" variant="secondary" onClick={() => void requests.refetch()}>
            Try again
          </Button>
        </Card>
      ) : shown.length === 0 ? (
        <Card padding="none">
          <EmptyState
            icon={<Inbox />}
            title={filter === 'open' ? 'Nothing to review' : 'No requests yet'}
            description="New requests from the home page show up here, and you get an email for each one."
          />
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((request) => (
            <li key={request.id}>
              <RequestCard
                request={request}
                onApprove={() => {
                  setPrefill({
                    groupName: request.group_name,
                    moderatorName: request.full_name,
                    moderatorEmail: request.email,
                    fromRequest: request.id,
                  });
                }}
                onDecide={(status) => {
                  setDecision({ request, status });
                }}
              />
            </li>
          ))}
        </ul>
      )}

      <CreateGroupSheet
        open={prefill !== undefined}
        onOpenChange={(open) => {
          if (!open) setPrefill(undefined);
        }}
        prefill={prefill}
      />
      <Sheet
        open={decision !== undefined}
        onOpenChange={(open) => {
          if (!open) setDecision(undefined);
        }}
        title={decision?.status === 'needs_info' ? 'Ask for more information' : 'Decline request'}
        {...(decision ? { description: decision.request.group_name } : {})}
      >
        {decision !== undefined && (
          <DecisionForm
            key={decision.request.id + decision.status}
            decision={decision}
            onDone={() => {
              setDecision(undefined);
            }}
          />
        )}
      </Sheet>
    </StaffPage>
  );
}
