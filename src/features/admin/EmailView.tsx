import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CircleAlert,
  CircleCheck,
  Clock,
  Inbox,
  MailCheck,
  MailWarning,
  RefreshCw,
  Send,
} from 'lucide-react';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import { StaffPage } from '@/features/staff/StaffShell';
import { AdminHeader, KpiStrip, Panel } from './ui';
import {
  describeMail,
  fetchEmailStatus,
  fetchMailConfig,
  relayProblem,
  sendQueuedMail,
  type EmailStatus,
} from './api';
import { dateTime, templateLabel, timeAgo } from './format';

const statusTone: Record<EmailStatus['recent'][number]['status'], BadgeTone> = {
  sent: 'receive',
  queued: 'pending',
  sending: 'pending',
  deferred: 'pending',
  failed: 'owe',
};
const statusText: Record<EmailStatus['recent'][number]['status'], string> = {
  sent: 'Sent',
  queued: 'Waiting',
  sending: 'Sending',
  deferred: 'Waiting',
  failed: 'Retrying',
};

function SetupSteps() {
  return (
    <Card padding="lg" className="border-pending/40">
      <div className="flex gap-3">
        <CircleAlert className="text-pending mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <div className="min-w-0">
          <h2 className="font-semibold">Email delivery isn&apos;t connected yet</h2>
          <p className="text-small text-ink-muted mt-1">
            Messages are saved and will go out as soon as delivery is connected. Nothing is lost. Setup takes
            about five minutes and sends mail from your own Gmail through Google Apps Script.
          </p>
          <ol className="text-small mt-4 flex list-decimal flex-col gap-2 pl-5">
            <li>
              Create a project at script.google.com and paste in{' '}
              <code className="bg-surface-sunken rounded px-1">integrations/apps-script/Code.gs</code>.
            </li>
            <li>
              In Project settings, add the Script property{' '}
              <code className="bg-surface-sunken rounded px-1">FAIRSPLIT_SECRET</code> with a long random
              value.
            </li>
            <li>
              Run checkSetup once to allow sending, then Deploy as a web app (execute as you, anyone can
              access).
            </li>
            <li>
              In Supabase, Edge Functions, Secrets, add{' '}
              <code className="bg-surface-sunken rounded px-1">APPS_SCRIPT_URL</code> (the /exec link) and{' '}
              <code className="bg-surface-sunken rounded px-1">APPS_SCRIPT_SECRET</code> (the same value as
              step 2).
            </li>
            <li>Come back here and choose “Send waiting email now”.</li>
          </ol>
        </div>
      </div>
    </Card>
  );
}

export function EmailView() {
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: ['admin', 'email'],
    queryFn: fetchEmailStatus,
    refetchInterval: 30_000,
  });
  const config = useQuery({
    queryKey: ['admin', 'mail-config'],
    queryFn: fetchMailConfig,
    staleTime: 60_000,
  });

  const send = useMutation({
    mutationFn: sendQueuedMail,
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
      const mail = describeMail(result.mail);
      toast(mail.title, mail.tone, mail.detail);
    },
    onError: (e) => {
      toast("Couldn't send email", 'error', e.message);
    },
  });

  const data = status.data;
  const connected = config.data?.configured;
  const problem = relayProblem(config.data?.relay ?? null);

  return (
    <StaffPage>
      <AdminHeader
        title="Email"
        description="Notifications to you, requesters and moderators. Failed messages retry automatically."
        actions={
          <Button
            variant="secondary"
            leadingIcon={<RefreshCw className="size-4" />}
            loading={send.isPending}
            onClick={() => {
              send.mutate();
            }}
          >
            Send waiting email now
          </Button>
        }
      />

      <div className="flex flex-col gap-5">
        {connected === false && <SetupSteps />}
        {connected === true && problem !== null && (
          <Card padding="lg" className="border-owe/40">
            <div className="flex gap-3">
              <CircleAlert className="text-owe mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="font-semibold">Email can&apos;t be sent yet</h2>
                <p className="text-small text-ink-muted mt-1">{problem}</p>
                <Button
                  size="sm"
                  variant="secondary"
                  className="mt-3"
                  loading={config.isFetching}
                  onClick={() => void config.refetch()}
                >
                  Check again
                </Button>
              </div>
            </div>
          </Card>
        )}
        {connected === true && problem === null && (
          <p className="text-small text-receive flex items-center gap-2">
            <CircleCheck className="size-4" aria-hidden="true" />
            Delivery connected through Google Apps Script
            {config.data?.relay?.scriptId ? ` (script ${config.data.relay.scriptId.slice(0, 10)}…)` : ''}.
          </p>
        )}

        {!data ? (
          status.isError ? (
            <Card padding="lg">
              <p className="font-medium">Couldn&apos;t load email status.</p>
            </Card>
          ) : (
            <Skeleton className="rounded-card h-24" />
          )
        ) : (
          <>
            <KpiStrip
              items={[
                { label: 'Waiting', value: data.queued, note: 'Goes out on the next run', icon: <Clock /> },
                {
                  label: 'Retrying',
                  value: data.failed,
                  note: data.failed > 0 ? 'Failed at least once' : 'No failures',
                  icon: <MailWarning />,
                  ...(data.failed > 0 ? { tone: 'attention' as const } : {}),
                },
                { label: 'Sent this week', value: data.sent_7d, icon: <MailCheck /> },
                {
                  label: 'Last sent',
                  value: data.last_sent_at ? timeAgo(data.last_sent_at) : 'Never',
                  icon: <Send />,
                },
              ]}
            />

            <Panel title="Recent messages" note="Newest first" icon={<Inbox />} flush>
              {data.recent.length === 0 ? (
                <p className="text-small text-ink-muted px-4 pb-4 sm:px-5">No email yet.</p>
              ) : (
                <ul>
                  {data.recent.map((m) => (
                    <li
                      key={m.id}
                      className="border-line flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-4 py-3 sm:px-5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-small font-medium">{templateLabel[m.template] ?? m.template}</p>
                        <p className="text-caption text-ink-muted truncate">To {m.to}</p>
                      </div>
                      <div className="text-right">
                        <Badge tone={statusTone[m.status]}>{statusText[m.status]}</Badge>
                        <p
                          className="text-caption text-ink-muted mt-1"
                          title={dateTime.format(new Date(m.created_at))}
                        >
                          {m.sent_at ? `Sent ${timeAgo(m.sent_at)}` : `Queued ${timeAgo(m.created_at)}`}
                        </p>
                      </div>
                      {m.last_error !== null && m.status !== 'sent' && (
                        <p className="text-caption text-owe w-full">
                          Attempt {m.attempts}: {m.last_error}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </>
        )}
      </div>
    </StaffPage>
  );
}
