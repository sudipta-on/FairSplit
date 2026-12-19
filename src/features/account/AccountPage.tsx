import { useEffect, useState, type ReactNode, type SyntheticEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  AtSign,
  Check,
  LockKeyhole,
  LogOut,
  MonitorSmartphone,
  Phone,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { MODERATOR_PACK_IDS, PACK_IDS, packUrl } from '@/components/ui/stickerPack';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import {
  checkUsername,
  fetchAccount,
  groupKeys,
  updateProfile,
  updateUsername,
  type Account,
} from '@/features/groups/api';
import { useStaffExit } from '@/features/staff/StaffGate';
import {
  ContactSetting,
  EmailSetting,
  MpinSetting,
  PasswordSetting,
  SettingRow,
  StatusBadge,
} from './SignInCards';
import { StaffPage, StaffPageHeader } from '@/features/staff/StaffShell';

const SECTIONS = [
  { id: 'profile', label: 'Profile', icon: <UserRound /> },
  { id: 'sign-in', label: 'Sign-in', icon: <AtSign /> },
  { id: 'security', label: 'Security', icon: <LockKeyhole /> },
  { id: 'contact', label: 'Contact', icon: <Phone />, people: true },
  { id: 'session', label: 'Session', icon: <MonitorSmartphone /> },
] as const;

/**
 * Account settings for everyone, in sections: profile, sign-in (username and email), security
 * (MPIN and password, both usable), contact details and the session. A short summary sits on top;
 * wide screens get a section list to jump around.
 */
export function AccountPage({ signInName }: { email: string; signInName: string }) {
  const account = useQuery({ queryKey: groupKeys.account, queryFn: fetchAccount });
  const { signOut, switchAccount } = useStaffExit();
  const staffAdmin = account.data?.isStaffAdmin === true;
  const sections = SECTIONS.filter((s) => !('people' in s) || !staffAdmin);
  const jump = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <StaffPage>
      <StaffPageHeader title="Account" description="Your profile, how you sign in, and who can reach you." />
      {account.isPending ? (
        <div className="flex flex-col gap-5">
          <Skeleton className="rounded-card h-32" />
          <Skeleton className="rounded-card h-96" />
        </div>
      ) : account.isError ? (
        <Card padding="lg">
          <p className="font-medium">Couldn&apos;t load your account.</p>
          <p className="text-small text-ink-muted mt-1">{account.error.message}</p>
          <Button className="mt-4" variant="secondary" onClick={() => void account.refetch()}>
            Try again
          </Button>
        </Card>
      ) : (
        <>
          <IdentityCard account={account.data} fallbackName={signInName} />

          <nav aria-label="Account sections" className="-mx-1 mt-5 overflow-x-auto pb-1 lg:hidden">
            <ul className="flex gap-2 px-1">
              {sections.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => {
                      jump(s.id);
                    }}
                    className="border-line text-small text-ink-muted hover:text-ink hover:border-line-strong bg-surface inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 font-medium whitespace-nowrap transition-colors [&_svg]:size-4"
                  >
                    {s.icon}
                    {s.label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <div className="mt-6 grid gap-8 lg:mt-8 lg:grid-cols-[11rem_minmax(0,1fr)]">
            <nav aria-label="Account sections" className="hidden lg:block">
              <ul className="sticky top-8 flex flex-col gap-0.5">
                {sections.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => {
                        jump(s.id);
                      }}
                      className="text-small text-ink-muted hover:bg-surface-sunken hover:text-ink rounded-control flex w-full items-center gap-2.5 px-3 py-2 text-left font-medium transition-colors [&_svg]:size-4"
                    >
                      {s.icon}
                      {s.label}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>

            <div className="flex max-w-3xl min-w-0 flex-col gap-10">
              <Section
                id="profile"
                title="Profile"
                description="How you appear to the people in your groups."
              >
                <Card padding="lg">
                  <ProfileCard
                    key={`${account.data.name ?? ''}-${account.data.avatarId ?? ''}`}
                    account={account.data}
                    fallbackName={signInName}
                  />
                </Card>
              </Section>

              <Section
                id="sign-in"
                title="Sign-in"
                description="The username and email that identify you when you sign in."
              >
                <Card padding="none" className="divide-line divide-y">
                  <UsernameCard key={account.data.username ?? ''} account={account.data} />
                  {!staffAdmin && <EmailSetting account={account.data} />}
                </Card>
              </Section>

              <Section
                id="security"
                title="Security"
                description={
                  staffAdmin
                    ? 'The administrator signs in with a password only.'
                    : 'Keep an MPIN for quick sign-in and a password for when you prefer it. Both work.'
                }
              >
                <Card padding="none" className="divide-line divide-y">
                  {!staffAdmin && <MpinSetting account={account.data} />}
                  <PasswordSetting account={account.data} />
                </Card>
              </Section>

              {!staffAdmin && (
                <Section id="contact" title="Contact" description="Choose what your group can see.">
                  <Card padding="none">
                    <ContactSetting
                      key={`${account.data.phone ?? ''}-${String(account.data.shareContact)}`}
                      account={account.data}
                    />
                  </Card>
                </Section>
              )}

              <Section id="session" title="Session" description="This device.">
                <Card padding="none">
                  <SettingRow
                    icon={<MonitorSmartphone />}
                    title={`Signed in as ${account.data.username !== null ? `@${account.data.username}` : signInName}`}
                    description="Switch account signs you out here so someone else can sign in on this device."
                  />
                  <div className="flex flex-wrap gap-2 px-5 pb-5 md:px-6 md:pl-[4.625rem]">
                    <Button
                      variant="secondary"
                      leadingIcon={<ArrowLeftRight className="size-4" />}
                      onClick={() => void switchAccount()}
                    >
                      Switch account
                    </Button>
                    <Button
                      variant="secondary"
                      leadingIcon={<LogOut className="size-4" />}
                      onClick={() => void signOut()}
                    >
                      Sign out
                    </Button>
                  </div>
                </Card>
              </Section>
            </div>
          </div>
        </>
      )}
    </StaffPage>
  );
}

function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 lg:scroll-mt-8">
      <h2 id={`${id}-title`} className="font-display text-title font-semibold">
        {title}
      </h2>
      <p className="text-small text-ink-muted mt-0.5 mb-4">{description}</p>
      {children}
    </section>
  );
}

/** Who is signed in, and how they can sign in, at a glance. */
function IdentityCard({ account, fallbackName }: { account: Account; fallbackName: string }) {
  const name = account.name ?? fallbackName;
  const methods = [
    { label: 'MPIN', on: account.hasPin, hidden: account.isStaffAdmin },
    { label: 'Password', on: true, hidden: false },
    { label: 'Email', on: account.email !== null, hidden: account.isStaffAdmin },
  ].filter((m) => !m.hidden);
  return (
    <Card padding="lg" className="overflow-hidden">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <Avatar name={name} avatarId={account.avatarId} size="xl" />
        <div className="min-w-0 flex-1">
          <p className="font-display text-title truncate font-semibold">{name}</p>
          <p className="text-small text-ink-muted truncate">
            {[account.username !== null ? `@${account.username}` : null, account.email]
              .filter(Boolean)
              .join(', ') || 'No username or email yet'}
          </p>
          {account.memberships.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {account.memberships.map((m) => (
                <Badge key={m.memberId} tone={m.role === 'moderator' ? 'accent' : 'neutral'}>
                  {m.groupName}
                  {m.role === 'moderator' ? ', moderator' : ''}
                </Badge>
              ))}
            </div>
          )}
        </div>
        <dl className="border-line grid shrink-0 grid-cols-3 gap-x-5 gap-y-1 border-t pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6">
          {methods.map((m) => (
            <div key={m.label}>
              <dt className="text-caption text-ink-muted">{m.label}</dt>
              <dd className={cn('text-small font-medium', m.on ? 'text-receive' : 'text-ink-subtle')}>
                {m.on ? 'On' : 'Off'}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Card>
  );
}

function ProfileCard({ account, fallbackName }: { account: Account; fallbackName: string }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(account.name ?? fallbackName);
  // Only images from the avatar folder are offered; anything older shows as initials.
  // Moderator-only avatars are offered to moderators and the superadmin; the server checks again.
  const moderator = account.isStaffAdmin || account.memberships.some((m) => m.role === 'moderator');
  const offered = (id: string | null) =>
    packUrl(id) !== undefined && (moderator || !(id ?? '').startsWith('pm-'));
  const savedAvatar = offered(account.avatarId) ? account.avatarId : null;
  const [avatarId, setAvatarId] = useState<string | null>(savedAvatar);
  const [submitted, setSubmitted] = useState(false);
  const clean = name.trim();
  const nameError =
    submitted && (clean.length < 1 || clean.length > 40) ? 'Use 1 to 40 characters.' : undefined;
  const changed = clean !== (account.name ?? fallbackName) || avatarId !== savedAvatar;

  const save = useMutation({
    mutationFn: () => updateProfile(clean, avatarId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: groupKeys.account });
      await queryClient.invalidateQueries({ queryKey: groupKeys.all });
      toast('Profile saved', 'success', 'Your group sees the new name and avatar.');
    },
    onError: (error) => {
      toast("Profile wasn't saved", 'error', error.message);
    },
  });

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (clean.length < 1 || clean.length > 40) return;
    save.mutate();
  };

  const choice = (id: string | null, label: string) => {
    const selected = avatarId === id;
    return (
      <label
        key={id ?? 'initials'}
        title={label}
        className={cn(
          'relative grid cursor-pointer place-items-center rounded-full p-1 transition-shadow',
          selected ? 'ring-accent ring-2' : 'hover:ring-line-strong hover:ring-2',
        )}
      >
        <input
          type="radio"
          name="avatar"
          className="peer sr-only"
          checked={selected}
          aria-label={label}
          onChange={() => {
            setAvatarId(id);
          }}
        />
        <Avatar name={clean || fallbackName} avatarId={id} size="lg" />
        <span className="peer-focus-visible:outline-accent pointer-events-none absolute inset-0 rounded-full peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2" />
        {selected && (
          <span className="bg-accent text-on-accent ring-surface absolute right-0 bottom-0 grid size-5 place-items-center rounded-full ring-2">
            <Check className="size-3" aria-hidden="true" />
          </span>
        )}
      </label>
    );
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-6">
      <Input
        label="Display name"
        hint="Shown on bills, alerts and the members list."
        maxLength={40}
        autoComplete="name"
        value={name}
        error={nameError}
        onChange={(event) => {
          setName(event.target.value);
        }}
      />
      <fieldset>
        <legend className="text-small mb-3 font-medium">Avatar</legend>
        <div className="grid grid-cols-4 gap-3 sm:grid-cols-6">
          {choice(null, 'Initials')}
          {PACK_IDS.map((id) => choice(id, id.slice(3).replace(/-/g, ' ')))}
        </div>
        {moderator && MODERATOR_PACK_IDS.length > 0 && (
          <div className="border-line mt-5 border-t pt-4">
            <p className="text-small flex items-center gap-2 font-medium">
              <ShieldCheck className="text-accent size-4" aria-hidden="true" />
              Moderator avatars
            </p>
            <p className="text-caption text-ink-muted mt-0.5 mb-3">
              Only moderators can choose these. Everyone in your groups sees the one you pick.
            </p>
            <div className="grid grid-cols-4 gap-3 sm:grid-cols-6">
              {MODERATOR_PACK_IDS.map((id) => choice(id, id.slice(3).replace(/-/g, ' ')))}
            </div>
          </div>
        )}
      </fieldset>
      <Button type="submit" className="self-start" disabled={!changed} loading={save.isPending}>
        Save profile
      </Button>
    </form>
  );
}

const USERNAME = /^[a-z][a-z0-9_.]{2,23}$/;

/** A username to sign in with instead of the email address. Checked again (and for clashes) on the server. */
function UsernameCard({ account }: { account: Account }) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState(account.username ?? '');
  const clean = value.trim().toLowerCase();
  const changed = clean !== (account.username ?? '');
  // MPIN accounts sign in only with a username, so it can be changed but not removed.
  const required = account.hasPin;
  const shapeOk = USERNAME.test(clean);
  // Checks the name is free while typing (after a short pause); the save checks again.
  const [debounced, setDebounced] = useState(clean);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(clean);
    }, 350);
    return () => {
      window.clearTimeout(timer);
    };
  }, [clean]);
  const availability = useQuery({
    queryKey: ['username-status', debounced],
    queryFn: () => checkUsername(debounced),
    enabled: changed && shapeOk && debounced === clean,
    staleTime: 10_000,
  });
  const checking = changed && shapeOk && (debounced !== clean || availability.isFetching);
  const taken = changed && debounced === clean && availability.data === 'taken';
  const available = changed && debounced === clean && availability.data === 'ok' && !availability.isFetching;
  const problem =
    clean === '' && required
      ? 'You sign in with your username and MPIN, so it can’t be empty.'
      : clean !== '' && !shapeOk
        ? '3 to 24 characters: letters, numbers, “_” or “.”, starting with a letter.'
        : taken
          ? `@${clean} is taken. Try another.`
          : undefined;
  const blocked = problem !== undefined || (clean !== '' && changed && (checking || !available));

  const save = useMutation({
    mutationFn: () => updateUsername(clean),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: groupKeys.account });
      toast(
        saved ? 'Username saved' : 'Username removed',
        'success',
        saved
          ? required
            ? `Sign in with ${saved} and your MPIN from now on.`
            : `You can now sign in with ${saved} or your email.`
          : 'Sign in with your email address.',
      );
    },
    onError: (error) => {
      toast("Username wasn't saved", 'error', error.message);
    },
  });

  return (
    <SettingRow
      icon={<AtSign />}
      title="Username"
      status={
        <StatusBadge
          on={account.username !== null}
          onLabel={`@${account.username ?? ''}`}
          offLabel="Not set"
        />
      }
      description={
        required
          ? 'You sign in with this username and your MPIN or password.'
          : `Sign in with this or your email address. Leave it empty to use only your email.`
      }
      open
    >
      <form
        noValidate
        className="flex max-w-md flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!blocked) save.mutate();
        }}
      >
        <Input
          label="Username"
          leading="@"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={24}
          placeholder="ravi.k"
          value={value}
          error={problem}
          onChange={(event) => {
            setValue(event.target.value.replace(/\s/g, '').toLowerCase());
          }}
        />
        <p className="text-caption min-h-4" role="status" aria-live="polite">
          {checking ? (
            <span className="text-ink-muted">Checking @{clean}…</span>
          ) : available ? (
            <span className="text-receive inline-flex items-center gap-1">
              <Check className="size-3.5" aria-hidden="true" />@{clean} is available
            </span>
          ) : availability.isError && changed ? (
            <span className="text-owe">Couldn&apos;t check this name. Try again.</span>
          ) : null}
        </p>
        <Button type="submit" className="self-start" disabled={!changed || blocked} loading={save.isPending}>
          {clean === '' && account.username !== null ? 'Remove username' : 'Save username'}
        </Button>
      </form>
    </SettingRow>
  );
}
