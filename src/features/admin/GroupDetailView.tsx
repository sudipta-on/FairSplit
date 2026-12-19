import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowLeft,
  Copy,
  EyeOff,
  Info,
  KeyRound,
  Mail,
  Send,
  StickyNote,
  Trash2,
  UsersRound,
} from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button, buttonClasses } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import { StaffPage } from '@/features/staff/StaffShell';
import { adminDeleteGroup, adminResetMemberLogin, type LoginResult } from '@/features/groups/api';
import { ConfirmIdentity, CredentialsCard } from '@/features/groups/credentials';
import {
  describeMail,
  fetchGroupDetail,
  resendInvite,
  setGroupNote,
  setGroupStatus,
  type GroupDetail,
  type GroupStatus,
} from './api';
import { dateOnly, dateTime, groupLabel, groupTone, memberLabel, memberTone, modeLabel } from './format';
import { ActivityTimeline, Panel } from './ui';

function Section({
  title,
  icon,
  children,
  flush = false,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  flush?: boolean;
}) {
  return (
    <Panel title={title} flush={flush} {...(icon !== undefined ? { icon } : {})}>
      {children}
    </Panel>
  );
}

function Figure({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-caption text-ink-muted">{label}</dt>
      <dd className="text-small mt-0.5 truncate font-medium">{value}</dd>
    </div>
  );
}

function NoteEditor({ groupId, initial }: { groupId: string; initial: string }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState(initial);
  const save = useMutation({
    mutationFn: () => setGroupNote(groupId, note),
    onSuccess: () => {
      toast('Note saved', 'success');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'group', groupId] });
    },
    onError: (e) => {
      toast("Note wasn't saved", 'error', e.message);
    },
  });
  return (
    <div className="flex flex-col gap-3">
      <label htmlFor="admin-note" className="sr-only">
        Admin note
      </label>
      <textarea
        id="admin-note"
        rows={4}
        maxLength={2000}
        value={note}
        placeholder="Anything other admins should know about this group."
        onChange={(e) => {
          setNote(e.target.value);
        }}
        className="rounded-control border-line-strong bg-surface text-small focus:border-accent focus:ring-accent-soft border px-3 py-2.5 outline-none focus:ring-2"
      />
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        disabled={note === initial}
        loading={save.isPending}
        onClick={() => {
          save.mutate();
        }}
      >
        Save note
      </Button>
    </div>
  );
}

const statusActions: Record<
  GroupStatus,
  { to: GroupStatus; label: string; variant: 'secondary' | 'danger' | 'ghost' }[]
> = {
  active: [
    { to: 'suspended', label: 'Suspend', variant: 'secondary' },
    { to: 'archived', label: 'Archive', variant: 'ghost' },
  ],
  suspended: [
    { to: 'active', label: 'Reactivate', variant: 'secondary' },
    { to: 'archived', label: 'Archive', variant: 'ghost' },
  ],
  archived: [{ to: 'active', label: 'Restore', variant: 'secondary' }],
};

function Detail({ detail }: { detail: GroupDetail }) {
  const queryClient = useQueryClient();
  const { group } = detail;
  const moderator = detail.members.find((m) => m.role === 'moderator');
  const [resetting, setResetting] = useState<GroupDetail['members'][number] | null>(null);

  const invite = useMutation({
    mutationFn: () => resendInvite(group.id),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
      const mail = describeMail(result.mail);
      toast(mail.tone === 'success' ? 'Invite sent' : mail.title, mail.tone, mail.detail);
    },
    onError: (e) => {
      toast("Invite wasn't sent", 'error', e.message);
    },
  });

  const status = useMutation({
    mutationFn: (to: GroupStatus) => setGroupStatus(group.id, to),
    onSuccess: (_d, to) => {
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
      toast(`Group ${groupLabel[to].toLowerCase()}`, 'success');
    },
    onError: (e) => {
      toast("Status wasn't changed", 'error', e.message);
    },
  });

  return (
    <>
      <Card padding="none" className="mb-5 overflow-hidden">
        <div className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-3.5">
            <Avatar name={group.name} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-title sm:text-headline min-w-0 font-semibold break-words">
                  {group.name}
                </h1>
                <Badge tone={groupTone[group.status]}>{groupLabel[group.status]}</Badge>
              </div>
              <button
                type="button"
                className="text-small text-ink-muted hover:text-ink mt-1 inline-flex items-center gap-1.5 font-mono tracking-wide"
                onClick={() => {
                  void navigator.clipboard.writeText(group.code).then(() => {
                    toast('Group code copied', 'info');
                  });
                }}
              >
                {group.code}
                <Copy className="size-3.5" aria-hidden="true" />
                <span className="sr-only">Copy group code</span>
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap lg:justify-end">
            {moderator !== undefined && moderator.status !== 'inactive' && (
              <Button
                size="sm"
                className="col-span-2"
                leadingIcon={<Send className="size-4" />}
                loading={invite.isPending}
                onClick={() => {
                  invite.mutate();
                }}
              >
                {moderator.status === 'invited' ? 'Resend invite' : 'Email sign-in details'}
              </Button>
            )}
            {statusActions[group.status].map((action) => (
              <Button
                key={action.to}
                size="sm"
                variant={action.variant === 'ghost' ? 'secondary' : action.variant}
                disabled={status.isPending}
                loading={status.isPending && status.variables === action.to}
                onClick={() => {
                  status.mutate(action.to);
                }}
              >
                {action.label}
              </Button>
            ))}
          </div>
        </div>
        <dl className="border-line bg-surface-sunken/50 grid grid-cols-2 gap-x-4 gap-y-3 border-t px-4 py-3.5 sm:grid-cols-4 sm:px-5">
          <Figure label="Moderator" value={moderator?.display_name ?? 'None'} />
          <Figure
            label="Members"
            value={`${String(detail.members.filter((m) => m.status !== 'inactive').length)} active of ${String(detail.members.length)}`}
          />
          <Figure label="Settles" value={modeLabel[group.settlement_mode]} />
          <Figure label="Created" value={dateOnly.format(new Date(group.created_at))} />
        </dl>
      </Card>

      <p className="text-caption text-ink-muted mb-5 flex items-start gap-2">
        <EyeOff className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        The note, the original request and the activity log are never shown to the group&apos;s moderator or
        members.
      </p>

      <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr] [&>*]:min-w-0">
        <div className="flex flex-col gap-5">
          <Section title={`Members (${String(detail.members.length)})`} icon={<UsersRound />} flush>
            <ul className="divide-line divide-y">
              {detail.members.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                  <Avatar name={m.display_name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-small flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium">
                      <span className="min-w-0 truncate">{m.display_name}</span>
                      {m.role === 'moderator' && <Badge tone="accent">Moderator</Badge>}
                    </p>
                    <p className="text-caption text-ink-muted truncate">
                      <span className="font-mono">{m.member_code}</span>
                      {m.username !== null && <span>, @{m.username}</span>}
                      {m.contact_email !== null && <span>, {m.contact_email}</span>}
                    </p>
                  </div>
                  <Badge tone={memberTone[m.status]}>{memberLabel[m.status]}</Badge>
                  {m.has_account && m.status !== 'inactive' && (
                    <>
                      <IconButton
                        className="sm:hidden"
                        label={`Reset sign-in for ${m.display_name}`}
                        icon={<KeyRound />}
                        onClick={() => {
                          setResetting(m);
                        }}
                      />
                      <span className="hidden sm:inline-flex">
                        <Button
                          size="sm"
                          variant="ghost"
                          leadingIcon={<KeyRound className="size-4" />}
                          aria-label={`Reset sign-in for ${m.display_name}`}
                          onClick={() => {
                            setResetting(m);
                          }}
                        >
                          Reset sign-in
                        </Button>
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
            <p className="text-caption text-ink-muted border-line border-t px-4 py-3 sm:px-5">
              Moderators add members and their sign-ins. Reset a sign-in here if someone is locked out.
            </p>
          </Section>
          <Section title="Activity" icon={<Activity />} flush>
            <ActivityTimeline items={detail.activity} empty="No activity yet." />
          </Section>
        </div>
        <div className="flex flex-col gap-5">
          <Section title="Details" icon={<Info />}>
            <dl className="text-small grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
              <dt className="text-ink-muted">Settles</dt>
              <dd>{modeLabel[group.settlement_mode]}</dd>
              <dt className="text-ink-muted">Currency</dt>
              <dd>{group.currency}</dd>
              <dt className="text-ink-muted">Time zone</dt>
              <dd>{group.timezone}</dd>
              <dt className="text-ink-muted">Created</dt>
              <dd>{dateOnly.format(new Date(group.created_at))}</dd>
            </dl>
          </Section>
          <Section title="Original request" icon={<Mail />}>
            {detail.request === null ? (
              <p className="text-small text-ink-muted">Created directly by an administrator.</p>
            ) : (
              <div className="text-small flex flex-col gap-1.5">
                <p>
                  {detail.request.full_name},{' '}
                  <a
                    href={`mailto:${detail.request.email}`}
                    className="text-accent underline-offset-4 hover:underline"
                  >
                    {detail.request.email}
                  </a>
                </p>
                <p className="text-ink-muted">Sent {dateTime.format(new Date(detail.request.created_at))}</p>
                {detail.request.message !== null && (
                  <blockquote className="border-line-strong mt-1 border-l-2 pl-3 whitespace-pre-line">
                    {detail.request.message}
                  </blockquote>
                )}
              </div>
            )}
          </Section>
          <Section title="Admin note" icon={<StickyNote />}>
            <NoteEditor key={detail.admin_note} groupId={group.id} initial={detail.admin_note} />
          </Section>
          <DeleteGroup groupId={group.id} groupName={group.name} />
        </div>
      </div>
      <ResetSignInSheet
        member={resetting}
        groupName={group.name}
        onClose={() => {
          setResetting(null);
        }}
      />
    </>
  );
}

function ResetSignInSheet({
  member,
  groupName,
  onClose,
}: {
  member: GroupDetail['members'][number] | null;
  groupName: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [shown, setShown] = useState(member);
  const [login, setLogin] = useState<LoginResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (member !== null && member !== shown) {
    setShown(member);
    setLogin(null);
    setError(null);
  }
  const reset = useMutation({
    mutationFn: (secret: string) => adminResetMemberLogin(member?.id ?? '', secret),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
      const next = result.login ?? null;
      if (next?.pin) {
        setLogin(next);
        return;
      }
      toast(
        'Sign-in reset',
        'success',
        next?.method === 'password'
          ? `A temporary password was emailed to ${shown?.display_name ?? 'them'}. The old one no longer works.`
          : `A temporary MPIN was emailed to ${shown?.display_name ?? 'them'}. The old one no longer works.`,
      );
      onClose();
    },
    onError: (e) => {
      setError(e.message);
    },
  });

  return (
    <Sheet
      open={member !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Reset sign-in"
      {...(shown
        ? { description: `${shown.display_name}${shown.username ? `, @${shown.username}` : ''}` }
        : {})}
    >
      {shown &&
        (login ? (
          <CredentialsCard name={shown.display_name} groupName={groupName} login={login} onDone={onClose} />
        ) : (
          <ConfirmIdentity
            title={`Reset ${shown.display_name}'s sign-in?`}
            description={
              shown.contact_email
                ? 'Their current MPIN or password stops working now, and new temporary details go to their email.'
                : 'Their current MPIN stops working now. You get a temporary MPIN to share with them.'
            }
            confirmLabel="Reset sign-in"
            pending={reset.isPending}
            error={error}
            onConfirm={(secret) => {
              setError(null);
              reset.mutate(secret);
            }}
            onCancel={onClose}
          />
        ))}
    </Sheet>
  );
}

/** Two-step deletion: the exact group name, then the administrator's own password. */
function DeleteGroup({ groupId, groupName }: { groupId: string; groupName: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim() === groupName;
  const remove = useMutation({
    mutationFn: (secret: string) => adminDeleteGroup(groupId, typed.trim(), secret),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      toast('Group deleted', 'success', `${groupName} and its shared bill links no longer open.`);
      void navigate('/admin/groups', { replace: true });
    },
    onError: (e) => {
      setError(e.message);
    },
  });

  return (
    <Section title="Delete group" icon={<Trash2 />}>
      {!open ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-small text-ink-muted">
            Removes the group for everyone: members can no longer open it and shared bill links stop working.
            The audit log is kept.
          </p>
          <Button
            size="sm"
            variant="danger"
            leadingIcon={<Trash2 className="size-4" />}
            onClick={() => {
              setOpen(true);
            }}
          >
            Delete group…
          </Button>
        </div>
      ) : (
        <ConfirmIdentity
          title={`Delete ${groupName}?`}
          description="This can't be undone from the console."
          confirmLabel="Delete group"
          danger
          pending={remove.isPending}
          error={error}
          onConfirm={(secret) => {
            if (!matches) {
              setError('Type the group name exactly as shown first.');
              return;
            }
            setError(null);
            remove.mutate(secret);
          }}
          onCancel={() => {
            setOpen(false);
            setTyped('');
            setError(null);
          }}
        >
          <Input
            label={`Type “${groupName}” to confirm`}
            autoComplete="off"
            spellCheck={false}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
            {...(typed !== '' && !matches ? { error: 'The name doesn’t match yet.' } : {})}
          />
        </ConfirmIdentity>
      )}
    </Section>
  );
}

export function GroupDetailView() {
  const { groupId = '' } = useParams();
  const detail = useQuery({
    queryKey: ['admin', 'group', groupId],
    queryFn: () => fetchGroupDetail(groupId),
    enabled: groupId !== '',
  });

  return (
    <StaffPage>
      <Link
        to="/admin/groups"
        className={cn(buttonClasses({ variant: 'ghost', size: 'sm' }), 'mb-4 -ml-2 gap-1.5')}
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        All groups
      </Link>
      {detail.isPending ? (
        <div className="flex flex-col gap-4" aria-busy="true">
          <span role="status" className="sr-only">
            Loading group
          </span>
          <Skeleton className="h-9 w-64" />
          <Skeleton className="rounded-card h-60" />
        </div>
      ) : detail.isError ? (
        <Card padding="lg">
          <p className="font-medium">Couldn&apos;t load this group.</p>
          <p className="text-small text-ink-muted mt-1">{detail.error.message}</p>
        </Card>
      ) : (
        <Detail detail={detail.data} />
      )}
    </StaffPage>
  );
}
