import { useId, useState, type SyntheticEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { KeyRound, ReceiptText, Search, Settings2, UserPlus, UsersRound } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import { StaffPage, StaffPageHeader } from '@/features/staff/StaffShell';
import { cn } from '@/lib/cn';
import { formatPaise } from '@/lib/money';
import {
  addMember,
  balanceStatus,
  currentMonth,
  groupKeys,
  resetMemberLogin,
  roleChoice,
  roleLabel,
  setupMemberLogin,
  updateMember,
  type Dashboard,
  type LoginResult,
  type Member,
  type RoleChoice,
} from './api';
import { BillSheet } from './BillSheet';
import { ConfirmIdentity, CredentialsCard } from './credentials';
import { GroupPicker } from './GroupPicker';
import { useDashboard, useGroupScope } from './scope';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const roleOptions = (['member', 'collector', 'moderator'] as const).map((value) => ({
  value,
  label: roleLabel[value],
}));

const roleHint: Record<RoleChoice, string> = {
  member: 'Sees the group’s expenses and their own balance.',
  collector: 'A member who collects payments. Bills show their UPI for paying.',
  moderator: 'Can add expenses and members, and manage the group.',
};

function accessOf(m: Member): { label: string; tone: BadgeTone } {
  if (m.status === 'inactive') return { label: 'Inactive', tone: 'neutral' };
  if (m.loginState === 'ready') return { label: 'Signs in', tone: 'receive' };
  if (m.loginState === 'temporary') return { label: 'Temporary MPIN', tone: 'pending' };
  if (m.hasAccount) return { label: 'Signs in', tone: 'receive' };
  return { label: 'No sign-in', tone: 'neutral' };
}

/** "1.5" → 1.5; null when it isn't a ratio the server accepts. */
function parseShare(value: string): number | null {
  const n = Number(value.trim());
  return Number.isFinite(n) && n > 0 && n <= 100 && /^\d+(\.\d{1,2})?$/.test(value.trim()) ? n : null;
}

export function MembersView() {
  const { group, isModerator } = useGroupScope();
  const dashboard = useDashboard(group.id, currentMonth());
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [billFor, setBillFor] = useState<Member | null>(null);
  const data = dashboard.data;
  const writable = isModerator && group.status === 'active';

  return (
    <StaffPage>
      <StaffPageHeader
        title="Members"
        description={
          isModerator
            ? 'Add people, manage roles and sign-ins, and share bills.'
            : 'Everyone in the group and where they stand overall.'
        }
        actions={
          <>
            <GroupPicker />
            {writable && (
              <Button
                leadingIcon={<UserPlus className="size-4" />}
                onClick={() => {
                  setAdding(true);
                }}
              >
                Add member
              </Button>
            )}
          </>
        }
      />
      {dashboard.isPending ? (
        <Skeleton className="rounded-card h-72" />
      ) : dashboard.isError || !data ? (
        <Card padding="lg">
          <p className="font-medium">Couldn&apos;t load the members.</p>
          <p className="text-small text-ink-muted mt-1">{dashboard.error.message}</p>
          <Button className="mt-4" variant="secondary" onClick={() => void dashboard.refetch()}>
            Try again
          </Button>
        </Card>
      ) : data.members.length === 0 ? (
        <Card padding="none">
          <EmptyState
            icon={<UsersRound />}
            title="No members yet"
            description="Add the people you share costs with."
          />
        </Card>
      ) : (
        <MemberDirectory
          data={data}
          isModerator={isModerator}
          writable={writable}
          onManage={setEditing}
          onBill={setBillFor}
        />
      )}
      {data && (
        <>
          <AddMemberSheet open={adding} onOpenChange={setAdding} groupId={group.id} groupName={group.name} />
          <EditMemberSheet
            member={editing}
            dashboard={data}
            onBill={(m) => {
              setEditing(null);
              setBillFor(m);
            }}
            onClose={() => {
              setEditing(null);
            }}
          />
          <BillSheet
            member={billFor}
            people={data.members.filter((m) => m.status !== 'inactive')}
            initialMonth={currentMonth()}
            onClose={() => {
              setBillFor(null);
            }}
          />
        </>
      )}
    </StaffPage>
  );
}

export function AddMemberSheet({
  open,
  onOpenChange,
  groupId,
  groupName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  groupName: string;
}) {
  const [created, setCreated] = useState<{ name: string; login: LoginResult } | null>(null);
  const close = () => {
    onOpenChange(false);
    setCreated(null);
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
        else onOpenChange(true);
      }}
      title={created ? `${created.name} was added` : 'Add member'}
      description={
        created ? 'Here is how they sign in.' : 'Everyone gets a username and a 6-digit MPIN to sign in.'
      }
    >
      {created ? (
        <CredentialsCard name={created.name} groupName={groupName} login={created.login} onDone={close} />
      ) : (
        <AddMemberForm
          groupId={groupId}
          onCreated={(name, login) => {
            if (login?.pin) setCreated({ name, login });
            else close();
          }}
        />
      )}
    </Sheet>
  );
}

function AddMemberForm({
  groupId,
  onCreated,
}: {
  groupId: string;
  onCreated: (name: string, login: LoginResult | null) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<RoleChoice>('member');
  const [share, setShare] = useState('1');
  const [submitted, setSubmitted] = useState(false);
  const nameError = submitted && name.trim().length < 2 ? 'Enter their name.' : undefined;
  const emailError =
    submitted && email.trim() !== '' && !EMAIL.test(email.trim()) ? 'Enter a full email address.' : undefined;
  const shareError =
    submitted && parseShare(share) === null ? 'Use a number from 0.01 to 100, like 1 or 1.5.' : undefined;

  const add = useMutation({
    mutationFn: () => addMember(groupId, { name: name.trim(), email, role, share: parseShare(share) ?? 1 }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: groupKeys.all });
      const who = name.trim();
      if (!result.login)
        toast(
          `${who} added`,
          'warning',
          result.loginError ?? 'Their sign-in wasn’t created. Open them in Members to try again.',
        );
      else if (result.login.emailed && !result.login.pin)
        toast(
          `${who} added`,
          'success',
          result.mail?.sent
            ? `Their username and a temporary MPIN were emailed to ${email.trim()}.`
            : `Their sign-in email is queued for ${email.trim()} and will be retried.`,
        );
      onCreated(who, result.login ?? null);
    },
    onError: (error) => {
      toast("Member wasn't added", 'error', error.message);
    },
  });

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (name.trim().length < 2 || (email.trim() !== '' && !EMAIL.test(email.trim()))) return;
    if (parseShare(share) === null) return;
    add.mutate();
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <Input
        label="Name"
        autoComplete="off"
        maxLength={40}
        value={name}
        error={nameError}
        onChange={(event) => {
          setName(event.target.value);
        }}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label="Role"
          options={roleOptions}
          value={role}
          hint={roleHint[role]}
          onChange={(event) => {
            setRole(event.target.value as RoleChoice);
          }}
        />
        <Input
          label="Default split ratio"
          inputMode="decimal"
          value={share}
          error={shareError}
          hint="1 = one equal share. 2 pays double, 0.5 half."
          onChange={(event) => {
            setShare(event.target.value);
          }}
        />
      </div>
      <Input
        label="Email (optional)"
        type="email"
        autoComplete="off"
        inputMode="email"
        value={email}
        error={emailError}
        hint="With an email, we send them their username and a temporary MPIN. Without one, you get them here to share."
        onChange={(event) => {
          setEmail(event.target.value);
        }}
      />
      <Button
        type="submit"
        size="lg"
        fullWidth
        loading={add.isPending}
        leadingIcon={<UserPlus className="size-4" />}
      >
        {email.trim() !== '' ? 'Add and email sign-in' : 'Add and create sign-in'}
      </Button>
    </form>
  );
}

type EditStep = { kind: 'form' } | { kind: 'confirm-reset' } | { kind: 'credentials'; login: LoginResult };

function EditMemberSheet({
  member,
  dashboard,
  onBill,
  onClose,
}: {
  member: Member | null;
  dashboard: Dashboard;
  onBill: (member: Member) => void;
  onClose: () => void;
}) {
  const [shown, setShown] = useState(member);
  const [step, setStep] = useState<EditStep>({ kind: 'form' });
  if (member && member !== shown) {
    setShown(member);
    setStep({ kind: 'form' });
  }
  return (
    <Sheet
      open={member !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={
        step.kind === 'credentials'
          ? 'New sign-in details'
          : step.kind === 'confirm-reset'
            ? 'Reset sign-in'
            : shown
              ? shown.name
              : 'Member'
      }
      {...(shown && step.kind === 'form' ? { description: `Member code ${shown.code}` } : {})}
    >
      {shown && step.kind === 'credentials' && (
        <CredentialsCard
          name={shown.name}
          groupName={dashboard.group.name}
          login={step.login}
          onDone={onClose}
        />
      )}
      {shown && step.kind === 'confirm-reset' && (
        <ResetLogin
          member={shown}
          onCancel={() => {
            setStep({ kind: 'form' });
          }}
          onReset={(login) => {
            setStep({ kind: 'credentials', login });
          }}
        />
      )}
      {shown && step.kind === 'form' && (
        <EditMemberForm
          key={shown.id}
          member={shown}
          dashboard={dashboard}
          onBill={() => {
            onBill(shown);
          }}
          onReset={() => {
            setStep({ kind: 'confirm-reset' });
          }}
          onCreated={(login) => {
            if (login.pin) setStep({ kind: 'credentials', login });
            else onClose();
          }}
          onDone={onClose}
        />
      )}
    </Sheet>
  );
}

function ResetLogin({
  member,
  onCancel,
  onReset,
}: {
  member: Member;
  onCancel: () => void;
  onReset: (login: LoginResult) => void;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const reset = useMutation({
    mutationFn: (secret: string) => resetMemberLogin(member.id, secret),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: groupKeys.all });
      if (!result.login) return;
      if (result.login.pin) onReset(result.login);
      else {
        toast(
          'Sign-in reset',
          'success',
          `${member.name}'s new temporary MPIN was sent to their email. Their old one no longer works.`,
        );
        onCancel();
      }
    },
    onError: (e) => {
      setError(e.message);
    },
  });
  return (
    <ConfirmIdentity
      title={`Reset ${member.name}'s MPIN?`}
      description={
        member.email
          ? 'Their current MPIN stops working now. A new temporary MPIN goes to their email.'
          : 'Their current MPIN stops working now. You get a new temporary MPIN to share with them.'
      }
      confirmLabel="Reset MPIN"
      pending={reset.isPending}
      error={error}
      onConfirm={(secret) => {
        setError(null);
        reset.mutate(secret);
      }}
      onCancel={onCancel}
    />
  );
}

function EditMemberForm({
  member,
  dashboard,
  onBill,
  onReset,
  onCreated,
  onDone,
}: {
  member: Member;
  dashboard: Dashboard;
  onBill: () => void;
  onReset: () => void;
  onCreated: (login: LoginResult) => void;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const balance = dashboard.balances.get(member.id) ?? 0n;
  const isMe = member.id === dashboard.me.memberId;
  const [name, setName] = useState(member.name);
  const [email, setEmail] = useState(member.email ?? '');
  const [role, setRole] = useState<RoleChoice>(roleChoice(member, dashboard.group.collectorId));
  const [share, setShare] = useState(member.defaultShare);
  const [active, setActive] = useState(member.status !== 'inactive');
  const emailLocked = member.hasAccount;
  const fieldId = useId();
  const shareError = parseShare(share) === null ? 'Use a number from 0.01 to 100.' : undefined;

  const save = useMutation({
    mutationFn: () =>
      updateMember(member.id, {
        name: name.trim(),
        email: email.trim(),
        active,
        role,
        share: parseShare(share) ?? 1,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: groupKeys.all });
      toast('Saved', 'success');
      onDone();
    },
    onError: (error) => {
      toast("Changes weren't saved", 'error', error.message);
    },
  });

  const create = useMutation({
    mutationFn: () => setupMemberLogin(member.id),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: groupKeys.all });
      if (!result.login) return;
      if (!result.login.pin)
        toast('Sign-in created', 'success', `Their username and a temporary MPIN were emailed to them.`);
      onCreated(result.login);
    },
    onError: (error) => {
      toast("Sign-in wasn't created", 'error', error.message);
    },
  });

  const canReset = member.hasAccount && !isMe && member.role !== 'moderator' && member.status !== 'inactive';

  return (
    <div className="flex flex-col gap-6">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (shareError) return;
          save.mutate();
        }}
        className="flex flex-col gap-4"
      >
        <Input
          label="Name"
          maxLength={40}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Role"
            options={roleOptions}
            value={role}
            hint={isMe && role !== 'moderator' ? 'You will lose moderator access.' : roleHint[role]}
            onChange={(event) => {
              setRole(event.target.value as RoleChoice);
            }}
          />
          <Input
            label="Default split ratio"
            inputMode="decimal"
            value={share}
            error={shareError}
            hint="Used for new expenses. 1 = one share."
            onChange={(event) => {
              setShare(event.target.value);
            }}
          />
        </div>
        <Input
          label="Email"
          type="email"
          inputMode="email"
          value={email}
          disabled={emailLocked}
          hint={
            emailLocked
              ? 'They already have a sign-in, so their email can’t be changed here.'
              : 'Optional. With an email, their sign-in details are sent there.'
          }
          onChange={(event) => {
            setEmail(event.target.value);
          }}
        />
        {!isMe && (
          <div className="bg-surface-sunken rounded-control flex items-start gap-3 p-4">
            <input
              id={`${fieldId}-active`}
              type="checkbox"
              checked={active}
              aria-describedby={`${fieldId}-active-hint`}
              onChange={(event) => {
                setActive(event.target.checked);
              }}
              className="accent-accent mt-0.5 size-5"
            />
            <div>
              <label htmlFor={`${fieldId}-active`} className="font-medium">
                Active member
              </label>
              <p id={`${fieldId}-active-hint`} className="text-small text-ink-muted">
                {balance !== 0n
                  ? 'Someone with an unsettled balance can’t be made inactive.'
                  : 'Inactive members are left out of new expenses but stay in past ones.'}
              </p>
            </div>
          </div>
        )}
        <Button type="submit" size="lg" fullWidth loading={save.isPending}>
          Save changes
        </Button>
      </form>

      <section className="border-line flex flex-col gap-2 border-t pt-5">
        <h3 className="text-small text-ink-muted font-medium">Bill and sign-in</h3>
        <Button
          variant="secondary"
          fullWidth
          leadingIcon={<ReceiptText className="size-4" />}
          onClick={onBill}
        >
          Prepare bill
        </Button>
        {!member.hasAccount && member.status !== 'inactive' && (
          <Button
            variant="secondary"
            fullWidth
            loading={create.isPending}
            leadingIcon={<KeyRound className="size-4" />}
            onClick={() => {
              create.mutate();
            }}
          >
            Create sign-in
          </Button>
        )}
        {canReset && (
          <Button
            variant="secondary"
            fullWidth
            leadingIcon={<KeyRound className="size-4" />}
            onClick={onReset}
          >
            Reset MPIN
          </Button>
        )}
        {member.hasAccount && member.role === 'moderator' && !isMe && (
          <p className="text-small text-ink-muted">
            Another moderator&apos;s sign-in can only be reset by the administrator.
          </p>
        )}
      </section>
    </div>
  );
}

type Filter = 'all' | 'due' | 'refund' | 'signin';

/** The people in the group as cards, with a summary, search and quick filters. */
function MemberDirectory({
  data,
  isModerator,
  writable,
  onManage,
  onBill,
}: {
  data: Dashboard;
  isModerator: boolean;
  writable: boolean;
  onManage: (m: Member) => void;
  onBill: (m: Member) => void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const searchId = useId();
  const active = data.members.filter((m) => m.status !== 'inactive');
  const balanceOf = (m: Member) => data.balances.get(m.id) ?? 0n;
  const owing = active.filter((m) => balanceOf(m) < 0n && m.id !== data.group.collectorId);
  const owed = active.filter((m) => balanceOf(m) > 0n && m.id !== data.group.collectorId);
  const noSignIn = active.filter((m) => accessOf(m).label === 'No sign-in');
  const collector = data.members.find((m) => m.id === data.group.collectorId);
  const q = query.trim().toLowerCase();
  const shown = data.members.filter((m) => {
    if (
      q !== '' &&
      !m.name.toLowerCase().includes(q) &&
      !m.code.toLowerCase().includes(q) &&
      !(m.username ?? '').toLowerCase().includes(q)
    )
      return false;
    if (filter === 'due') return owing.includes(m);
    if (filter === 'refund') return owed.includes(m);
    if (filter === 'signin') return noSignIn.includes(m);
    return true;
  });
  const chips: { value: Filter; label: string; count: number }[] = [
    { value: 'all', label: 'Everyone', count: data.members.length },
    // Other people's balances are for moderators only (the server sends members just their own).
    ...(isModerator
      ? [
          { value: 'due' as const, label: 'Owe money', count: owing.length },
          { value: 'refund' as const, label: 'To pay back', count: owed.length },
          { value: 'signin' as const, label: 'No sign-in', count: noSignIn.length },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          label="People"
          value={String(active.length)}
          note={`${String(data.members.length - active.length)} inactive`}
        />
        {isModerator && (
          <>
            <Tile
              label="Owe the group"
              value={formatPaise(owing.reduce((sum, m) => sum - balanceOf(m), 0n))}
              note={`${String(owing.length)} ${owing.length === 1 ? 'person' : 'people'}`}
              tone={owing.length > 0 ? 'text-owe' : undefined}
            />
            <Tile
              label="Group owes them"
              value={formatPaise(owed.reduce((sum, m) => sum + balanceOf(m), 0n))}
              note={`${String(owed.length)} ${owed.length === 1 ? 'person' : 'people'}`}
              tone={owed.length > 0 ? 'text-receive' : undefined}
            />
          </>
        )}
        <Tile
          label="Collector"
          value={collector ? collector.name : 'None'}
          note={collector ? 'Everyone pays them' : 'People pay each other'}
        />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
          {chips.map((c) => (
            <button
              key={c.value}
              type="button"
              aria-pressed={filter === c.value}
              onClick={() => {
                setFilter(c.value);
              }}
              className={cn(
                'text-small inline-flex h-9 items-center gap-2 rounded-full border px-3.5 font-medium transition-colors',
                filter === c.value
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-line bg-surface text-ink-muted hover:text-ink hover:border-line-strong',
              )}
            >
              {c.label}
              <span
                className={cn(
                  'tabular rounded-full px-1.5 text-[0.6875rem] leading-5',
                  filter === c.value ? 'bg-accent text-on-accent' : 'bg-surface-sunken',
                )}
              >
                {c.count}
              </span>
            </button>
          ))}
        </div>
        <label
          htmlFor={searchId}
          className="border-line bg-surface focus-within:border-accent focus-within:ring-accent-soft rounded-control flex h-10 items-center gap-2 border px-3 focus-within:ring-2 sm:w-64"
        >
          <Search className="text-ink-subtle size-4 shrink-0" aria-hidden="true" />
          <span className="sr-only">Search members</span>
          <input
            id={searchId}
            type="search"
            placeholder="Search name, code or @username"
            className="text-small w-full min-w-0 bg-transparent outline-none"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />
        </label>
      </div>

      {shown.length === 0 ? (
        <Card padding="none">
          <EmptyState
            icon={<UsersRound />}
            title="Nobody matches"
            description="Try another name or filter."
          />
        </Card>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Members">
          {shown.map((m) => (
            <MemberCard
              key={m.id}
              member={m}
              data={data}
              isModerator={isModerator}
              writable={writable}
              onManage={onManage}
              onBill={onBill}
            />
          ))}
        </ul>
      )}
      <p className="text-caption text-ink-muted">
        Balances cover every month so far. Red means they owe the group; green means the group owes them.
      </p>
    </div>
  );
}

function Tile({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  tone?: string | undefined;
}) {
  return (
    <Card padding="none" className="p-4">
      <p className="text-small text-ink-muted">{label}</p>
      <p className={cn('font-display tabular mt-1 truncate text-[1.2rem] leading-tight font-semibold', tone)}>
        {value}
      </p>
      <p className="text-caption text-ink-muted mt-0.5 truncate">{note}</p>
    </Card>
  );
}

function MemberCard({
  member: m,
  data,
  isModerator,
  writable,
  onManage,
  onBill,
}: {
  member: Member;
  data: Dashboard;
  isModerator: boolean;
  writable: boolean;
  onManage: (m: Member) => void;
  onBill: (m: Member) => void;
}) {
  const access = accessOf(m);
  const balance = data.balances.get(m.id) ?? 0n;
  const status = balanceStatus({ closing: balance });
  const isCollector = data.group.collectorId === m.id;
  const isMe = m.id === data.me.memberId;
  return (
    <li
      className={cn(
        'rounded-card border-line bg-surface relative flex flex-col gap-4 border p-4 transition-shadow',
        m.status === 'inactive' && 'opacity-70',
        writable && 'hover:border-line-strong hover:shadow-[0_8px_24px_-12px_rgb(0_0_0/0.25)]',
      )}
    >
      <div className="flex items-start gap-3">
        <Avatar name={m.name} avatarId={m.avatarId} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">
            {m.name}
            {isMe && <span className="text-ink-muted font-normal"> (you)</span>}
          </p>
          <p className="text-caption text-ink-muted mt-0.5 flex flex-wrap gap-x-2">
            <span className="tabular">{m.code}</span>
            {isModerator && m.username && <span className="truncate">@{m.username}</span>}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {m.role === 'moderator' && <Badge tone="accent">Moderator</Badge>}
            {isCollector && <Badge tone="pending">Collector</Badge>}
            {isModerator && <Badge tone={access.tone}>{access.label}</Badge>}
            {isModerator && Number(m.defaultShare) !== 1 && (
              <Badge tone="neutral">Ratio ×{m.defaultShare}</Badge>
            )}
          </div>
        </div>
      </div>
      {(isModerator || isMe) && (
        <div className="bg-surface-sunken/60 rounded-control flex items-center justify-between gap-3 px-3 py-2.5">
          <span className="text-small text-ink-muted">
            {status.kind === 'due'
              ? 'Owes the group'
              : status.kind === 'refund'
                ? 'Group owes them'
                : 'Balance'}
          </span>
          <span
            className={cn(
              'tabular font-display font-semibold',
              status.kind === 'due'
                ? 'text-owe'
                : status.kind === 'refund'
                  ? 'text-receive'
                  : 'text-ink-muted',
            )}
          >
            {status.kind === 'settled' ? 'Settled' : formatPaise(status.amount)}
          </span>
        </div>
      )}
      <div className="mt-auto flex flex-wrap gap-2">
        {writable ? (
          <>
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<Settings2 className="size-3.5" />}
              aria-label={`Manage ${m.name}`}
              onClick={() => {
                onManage(m);
              }}
            >
              Manage
            </Button>
            {m.status !== 'inactive' && (
              <Button
                size="sm"
                variant="ghost"
                leadingIcon={<ReceiptText className="size-3.5" />}
                onClick={() => {
                  onBill(m);
                }}
              >
                Bill
              </Button>
            )}
          </>
        ) : (
          isMe && (
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<ReceiptText className="size-3.5" />}
              onClick={() => {
                onBill(m);
              }}
            >
              My bill
            </Button>
          )
        )}
      </div>
    </li>
  );
}
