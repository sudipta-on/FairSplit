import { useEffect, useState, type ReactNode, type SyntheticEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';
import type { Session } from '@supabase/supabase-js';
import { brand } from '@/app/brand';
import { NotFoundScreen } from '@/app/error-boundary';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { Button, buttonClasses } from '@/components/ui/Button';
import { PasswordChecklist, PasswordField } from '@/components/ui/PasswordField';
import { PinInput } from '@/components/ui/PinInput';
import { Spinner } from '@/components/ui/Spinner';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import { pinProblem } from '@/lib/pin';
import { setMyPin } from '@/features/groups/api';
import { supabase } from '@/services/supabase';
import {
  changePassword,
  fetchStaffStatus,
  MIN_PASSWORD_LENGTH,
  passwordProblem,
  signOutStaff,
  staffIdOf,
  homeFor,
  MEMBER_SIGNIN_PATH,
  SWITCH_ACCOUNT_PATH,
  verifyPassword,
  type StaffStatus,
} from '@/services/staffAuth';

/** Tracks the Supabase session. `undefined` while it is being read from storage. */
export function useSession() {
  // Without a configured backend there is no session to wait for.
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null);
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    void client.auth.getSession().then(({ data }) => {
      setSession(data.session);
    });
    const { data } = client.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => {
      data.subscription.unsubscribe();
    };
  }, []);
  return session;
}

/** Sign-out and switch-account actions shared by every staff screen. */
export function useStaffExit() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return {
    signOut: async () => {
      await signOutStaff();
      queryClient.clear();
      toast('Signed out', 'info');
      void navigate('/');
    },
    switchAccount: async () => {
      await signOutStaff();
      queryClient.clear();
      toast('Signed out', 'info', 'Now sign in with the other account.');
      void navigate(SWITCH_ACCOUNT_PATH);
    },
  };
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="bg-canvas min-h-dvh">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
        <Link to="/" className="font-display text-title font-semibold">
          {brand.name}
        </Link>
        <ThemeToggle />
      </div>
      <div className="mx-auto flex max-w-md flex-col justify-center px-6 py-10 md:py-16">{children}</div>
    </div>
  );
}

export interface StaffContext {
  session: Session;
  staff: StaffStatus;
  staffId: string;
}

/**
 * Loads the session and the account's roles, and handles every state before a workspace can show:
 * signed out, load failure, temporary password, wrong role. The server checks the role again on
 * every call; this only decides what to show.
 */
export function StaffGate({
  workspace,
  children,
}: {
  workspace: 'admin' | 'moderator' | 'member';
  children: (context: StaffContext) => ReactNode;
}) {
  const session = useSession();
  const { signOut, switchAccount } = useStaffExit();
  const status = useQuery({
    queryKey: ['staff-status', session?.user.id],
    queryFn: fetchStaffStatus,
    enabled: Boolean(session),
  });

  if (session === undefined || (session && status.isPending)) {
    return (
      <Centered>
        <Spinner className="text-accent mx-auto size-8" />
        <span className="sr-only" role="status">
          Loading
        </span>
      </Centered>
    );
  }

  if (session === null) {
    // The admin console is not advertised: to anyone signed out it looks like any missing page.
    if (workspace === 'admin') return <NotFoundScreen />;
    return (
      <Centered>
        <LockKeyhole className="text-accent size-10" aria-hidden="true" />
        <h1 className="font-display text-headline mt-4 font-semibold">Sign in to continue</h1>
        <p className="text-ink-muted mt-2">
          {workspace === 'moderator'
            ? 'This page is for group moderators.'
            : 'Sign in with the username and MPIN your moderator gave you.'}
        </p>
        <Link
          to={workspace === 'moderator' ? SWITCH_ACCOUNT_PATH : MEMBER_SIGNIN_PATH}
          className={cn(buttonClasses({ size: 'lg' }), 'mt-6 self-start')}
        >
          Go to sign in
        </Link>
      </Centered>
    );
  }

  const staff = status.data;
  const staffId = staffIdOf(session.user.email);
  if (status.isError || !staff) {
    return (
      <Centered>
        <h1 className="font-display text-headline font-semibold">Couldn&apos;t load your account</h1>
        <p className="text-ink-muted mt-2">Check your connection, then try again.</p>
        <div className="mt-6 flex gap-3">
          <Button onClick={() => void status.refetch()}>Try again</Button>
          <Button variant="secondary" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </Centered>
    );
  }

  if (staff.mustChangePassword) {
    return (
      <Centered>
        <ShieldCheck className="text-accent size-10" aria-hidden="true" />
        <h1 className="font-display text-headline mt-4 font-semibold">Choose your own password</h1>
        <p className="text-ink-muted mt-2">
          You signed in as {staffId} with a temporary password. Set a new one to continue. The temporary
          password stops working once you do.
        </p>
        <div className="mt-6">
          <PasswordForm
            submitLabel="Set password and continue"
            onDone={() => {
              toast('Password changed', 'success', 'Use your new password next time you sign in.');
              void status.refetch();
            }}
          />
        </div>
        <Button variant="ghost" className="mt-3 self-start" onClick={() => void signOut()}>
          Sign out
        </Button>
      </Centered>
    );
  }

  if (staff.mustChangePin) {
    return (
      <Centered>
        <KeyRound className="text-accent size-10" aria-hidden="true" />
        <h1 className="font-display text-headline mt-4 font-semibold">Choose your own MPIN</h1>
        <p className="text-ink-muted mt-2">
          You signed in with a temporary MPIN. Pick a 6-digit MPIN only you know. The temporary one stops
          working once you do.
        </p>
        <div className="mt-6">
          <PinForm
            currentLabel="Temporary MPIN"
            submitLabel="Set MPIN and continue"
            onDone={() => {
              toast('MPIN set', 'success', 'Use it with your username next time you sign in.');
              void status.refetch();
            }}
          />
        </div>
        <Button variant="ghost" className="mt-3 self-start" onClick={() => void signOut()}>
          Sign out
        </Button>
      </Centered>
    );
  }

  // Signed in, but not an administrator: send them to their own home, never hint at the console.
  if (workspace === 'admin' && !staff.isSuperadmin) return <Navigate to={homeFor(staff)} replace />;

  if (workspace === 'moderator' && staff.moderatorGroups === 0) {
    if (staff.memberGroups > 0) return <Navigate to="/me" replace />;
    return (
      <Centered>
        <h1 className="font-display text-headline font-semibold">No groups to moderate</h1>
        <p className="text-ink-muted mt-2">
          {staff.isSuperadmin
            ? `${staffId} doesn't moderate any group. Sign in with a moderator account to see the moderator workspace.`
            : `${staffId} isn't the moderator of an active group. If your group was archived, contact the FairSplit team.`}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          {staff.isSuperadmin && (
            <Link to="/admin" className={buttonClasses({})}>
              Back to the console
            </Link>
          )}
          <Button variant="secondary" onClick={() => void switchAccount()}>
            Switch account
          </Button>
        </div>
      </Centered>
    );
  }

  if (workspace === 'member' && staff.memberGroups === 0) {
    if (staff.moderatorGroups > 0) return <Navigate to="/moderator" replace />;
    if (staff.isSuperadmin) return <Navigate to="/admin" replace />;
    return (
      <Centered>
        <h1 className="font-display text-headline font-semibold">You&apos;re not in a group yet</h1>
        <p className="text-ink-muted mt-2">
          {staffId} isn&apos;t part of an active group. Ask your moderator to add you, or check that you
          signed in with the right email.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button onClick={() => void switchAccount()}>Switch account</Button>
          <Button variant="secondary" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </Centered>
    );
  }

  return <>{children({ session, staff, staffId })}</>;
}

/** Changes the MPIN: the current (or temporary) MPIN, then a new one twice. */
export function PinForm({
  onDone,
  currentLabel = 'Current MPIN',
  submitLabel = 'Change MPIN',
}: {
  onDone: () => void;
  currentLabel?: string;
  submitLabel?: string;
}) {
  const [current, setCurrent] = useState('');
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ current?: string; pin?: string; confirm?: string }>({});
  const [busy, setBusy] = useState(false);

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next: typeof errors = {};
    if (current.length !== 6) next.current = `Enter your ${currentLabel.toLowerCase()}.`;
    const issue = pinProblem(pin);
    if (issue !== undefined) next.pin = issue;
    else if (pin === current) next.pin = 'Choose an MPIN different from the current one.';
    else if (confirm !== pin) next.confirm = "The two MPINs don't match.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    try {
      const result = await setMyPin(current, pin);
      if (result === 'ok') {
        setCurrent('');
        setPin('');
        setConfirm('');
        onDone();
      } else {
        const message =
          result === 'locked'
            ? 'Too many wrong tries, so MPIN changes are paused for a while. Try again later.'
            : `That ${currentLabel.toLowerCase()} isn't right.`;
        setErrors({ current: message });
        setCurrent('');
        toast("MPIN wasn't changed", 'error', message);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Try again.';
      setErrors({ pin: message });
      toast("MPIN wasn't changed", 'error', message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      noValidate
      onSubmit={(event) => {
        void submit(event);
      }}
      className="flex flex-col gap-4"
    >
      <PinInput label={currentLabel} value={current} onChange={setCurrent} error={errors.current} />
      <PinInput
        label="New MPIN"
        autoComplete="new-password"
        value={pin}
        onChange={setPin}
        error={errors.pin}
      />
      <PinInput
        label="Repeat new MPIN"
        autoComplete="new-password"
        value={confirm}
        onChange={setConfirm}
        error={errors.confirm}
      />
      <p className="text-caption text-ink-muted">
        Avoid repeated digits (111111), patterns (121212) and runs (123456).
      </p>
      <Button type="submit" size="lg" fullWidth loading={busy}>
        {submitLabel}
      </Button>
    </form>
  );
}

/** New-password form with show/hide, Caps Lock warning, strength meter and a live match check. */
export function PasswordForm({
  onDone,
  submitLabel = 'Change password',
  verifyEmail,
}: {
  onDone: () => void;
  submitLabel?: string;
  /** When set, the current password for this address must be entered and is checked first. */
  verifyEmail?: string;
}) {
  const [current, setCurrent] = useState('');
  const [currentProblem, setCurrentProblem] = useState<string | undefined>();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const issue = passwordProblem(password, confirm);
    setProblem(issue);
    if (issue !== undefined) {
      toast("That password can't be used yet", 'warning', issue);
      return;
    }
    setBusy(true);
    if (verifyEmail !== undefined) {
      const check =
        current === ''
          ? { ok: false as const, message: 'Enter your current password.' }
          : await verifyPassword(verifyEmail, current);
      setCurrentProblem(check.ok ? undefined : check.message);
      if (!check.ok) {
        setBusy(false);
        toast("Password wasn't changed", 'error', check.message);
        return;
      }
    }
    const outcome = await changePassword(password);
    setBusy(false);
    if (outcome.ok) {
      setCurrent('');
      setPassword('');
      setConfirm('');
      onDone();
    } else {
      setProblem(outcome.message);
      toast("Password wasn't changed", 'error', outcome.message);
    }
  };

  return (
    <form
      noValidate
      onSubmit={(event) => {
        void submit(event);
      }}
      className="flex flex-col gap-4"
    >
      {verifyEmail !== undefined && (
        <PasswordField
          label="Current password"
          autoComplete="current-password"
          value={current}
          error={currentProblem}
          onChange={(event) => {
            setCurrent(event.target.value);
          }}
        />
      )}
      <PasswordField
        label="New password"
        autoComplete="new-password"
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
        }}
      />
      <PasswordField
        label="Repeat new password"
        autoComplete="new-password"
        value={confirm}
        onChange={(event) => {
          setConfirm(event.target.value);
        }}
        error={problem}
      />
      <PasswordChecklist password={password} confirm={confirm} minLength={MIN_PASSWORD_LENGTH} />
      <Button type="submit" size="lg" fullWidth loading={busy}>
        {submitLabel}
      </Button>
    </form>
  );
}
