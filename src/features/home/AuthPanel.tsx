import { useId, useRef, useState, useSyncExternalStore, type SyntheticEvent } from 'react';
import { AnimatePresence, motion, useAnimate, useReducedMotion } from 'motion/react';
import { useNavigate } from 'react-router';
import { ArrowLeft, ArrowLeftRight, CheckCircle2, KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { PasswordField } from '@/components/ui/PasswordField';
import { PinInput } from '@/components/ui/PinInput';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import {
  fetchStaffStatus,
  homeFor,
  signInStaff,
  signInWithPin,
  signOutStaff,
  staffIdOf,
} from '@/services/staffAuth';
import { rememberDevice, storedSessionEmail, subscribeSession } from '@/services/staffSession';
import { forgetLogin, rememberedLogin, rememberLogin } from '@/services/rememberedLogin';
import { SignInEmblem, type EmblemState } from './SignInEmblem';
import { RoleSwitch } from './RoleSwitch';
import {
  MESSAGE_LIMIT,
  submitGroupRequest,
  validateGroupRequest,
  type GroupRequestField,
  type GroupRequestInput,
} from '@/services/groupRequests';

export type AuthView = 'member' | 'moderator' | 'request';

function Notice({ children }: { children: string }) {
  return (
    <p role="alert" className="text-small bg-owe-soft text-owe rounded-control px-3.5 py-2.5">
      {children}
    </p>
  );
}

/** Shown instead of the form when this device already has a session. */
function SignedInCard({ email }: { email: string }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState<'continue' | 'switch' | null>(null);

  const continueOn = async () => {
    setBusy('continue');
    const destination = await fetchStaffStatus()
      .then(homeFor)
      .catch(() => '/moderator' as const);
    setBusy(null);
    void navigate(destination);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-surface-sunken rounded-control flex items-center gap-3 p-4">
        <CheckCircle2 className="text-receive size-6 shrink-0" aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-medium">You&apos;re signed in</p>
          <p className="text-small text-ink-muted truncate">as {staffIdOf(email)} on this device</p>
        </div>
      </div>
      <Button size="lg" fullWidth loading={busy === 'continue'} onClick={() => void continueOn()}>
        Continue to your dashboard
      </Button>
      <Button
        variant="secondary"
        fullWidth
        loading={busy === 'switch'}
        leadingIcon={<ArrowLeftRight className="size-4" />}
        onClick={() => {
          setBusy('switch');
          void signOutStaff().then(() => {
            setBusy(null);
            toast('Signed out', 'info', 'Now sign in with the other account.');
          });
        }}
      >
        Switch account
      </Button>
      <p className="text-caption text-ink-muted">
        {rememberDevice()
          ? 'You chose Remember me on this browser. Sign out when you’re done on a shared computer.'
          : 'For security you’re signed out after 5 minutes without activity, with a 1-minute warning.'}
      </p>
    </div>
  );
}

function SignIn({ kind }: { kind: 'member' | 'moderator' }) {
  const email = useSyncExternalStore(subscribeSession, storedSessionEmail, () => null);
  if (email !== null) return <SignedInCard email={email} />;
  return <SignInForm key={kind} kind={kind} />;
}

/** "Good evening" and friends, by the browser's clock. */
function greeting(now = new Date()) {
  const hour = now.getHours();
  if (hour < 2) return 'Up late?';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/** An on/off switch for "Remember me". */
function RememberSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  const reduce = useReducedMotion() ?? false;
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="flex items-center gap-2.5">
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={on}
          onClick={() => {
            onChange(!on);
          }}
          className={cn(
            'relative inline-flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200',
            on ? 'bg-accent' : 'bg-line-strong',
          )}
        >
          <motion.span
            className="bg-surface block size-5 rounded-full shadow-sm"
            animate={{ x: on ? 16 : 0 }}
            transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 500, damping: 32 }}
          />
        </button>
        <label htmlFor={id} className="text-small cursor-pointer font-medium">
          Remember me
        </label>
      </div>
      {/* <p id={`${id}-hint`} className="text-caption text-ink-muted max-w-[38ch]">
        {on
          ? 'Keeps you signed in on this browser and fills in your username next time. Not for shared computers.'
          : 'You’re signed out when you close the browser or after 5 minutes without activity.'}
      </p> */}
    </div>
  );
}

function SignInForm({ kind }: { kind: 'member' | 'moderator' }) {
  const navigate = useNavigate();
  const reduce = useReducedMotion() ?? false;
  const [saved, setSaved] = useState(() => rememberedLogin(kind));
  const [identifier, setIdentifier] = useState(saved?.username ?? '');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ identifier?: string; password?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [phase, setPhase] = useState<'idle' | 'busy' | 'error' | 'success'>('idle');
  const [remember, setRemember] = useState(saved !== null);
  const member = kind === 'member';
  // Members sign in with a username and MPIN by default; anyone can switch to a password.
  const [usePin, setUsePin] = useState(saved ? saved.method === 'pin' : member);
  const [pin, setPin] = useState('');
  const identifierRef = useRef<HTMLInputElement>(null);
  const [fieldsScope, animateFields] = useAnimate<HTMLDivElement>();
  const busy = phase === 'busy';
  const typing = identifier.length > 0 || password.length > 0 || pin.length > 0;
  const emblem: EmblemState = phase === 'idle' ? (typing ? 'typing' : 'idle') : phase;

  const forget = () => {
    forgetLogin();
    setSaved(null);
    setRemember(false);
    setIdentifier('');
    setUsePin(member);
    requestAnimationFrame(() => identifierRef.current?.focus());
  };

  /** A small head-shake of the fields when something is wrong. */
  const shake = () => {
    if (reduce) return;
    void animateFields(fieldsScope.current, { x: [0, -10, 9, -6, 4, 0] }, { duration: 0.42 });
  };

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next: { identifier?: string; password?: string } = {};
    const value = identifier.trim();
    if (usePin) {
      if (!/^[a-zA-Z0-9._-]{3,}$/.test(value)) next.identifier = 'Enter your username.';
      if (pin.length !== 6) next.password = 'Enter your 6-digit MPIN.';
    } else {
      if (value.includes('@') ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) : value.length < 3)
        next.identifier = 'Enter your email address or username.';
      if (password.length === 0) next.password = 'Enter your password.';
    }
    setErrors(next);
    setFailure(null);
    if (Object.keys(next).length > 0) {
      setPhase('error');
      shake();
      return;
    }
    setPhase('busy');
    const outcome = usePin
      ? await signInWithPin(value, pin, remember)
      : await signInStaff(value, password, remember);
    if (!outcome.ok) {
      setPhase('error');
      shake();
      setFailure(outcome.message);
      setPassword('');
      setPin('');
      toast("Couldn't sign in", 'error', outcome.message);
      return;
    }
    // Remember me: only the username and how it signed in are kept, never the password or MPIN.
    if (remember) rememberLogin({ kind, username: value, method: usePin ? 'pin' : 'password' });
    else forgetLogin();
    // Everyone lands in their own workspace; the server checks the role again on every call.
    const destination = await fetchStaffStatus()
      .then(homeFor)
      .catch(() => (member ? ('/me' as const) : ('/moderator' as const)));
    setPhase('success');
    toast('Signed in', 'success');
    window.setTimeout(
      () => {
        void navigate(destination);
      },
      reduce ? 0 : 650,
    );
  };

  /** Each block fades up in turn when the form opens. */
  const rise = (index: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 10 },
          animate: { opacity: 1, y: 0 },
          transition: { delay: 0.04 * index, duration: 0.3, ease: [0.22, 1, 0.36, 1] as const },
        };

  return (
    <form
      noValidate
      onSubmit={(event) => {
        void submit(event);
      }}
      className="mx-auto flex w-full max-w-sm flex-col gap-3.5 text-center"
    >
      <motion.div {...rise(0)} className="flex flex-col items-center gap-3">
        <div className="relative grid place-items-center">
          {/* A slow, soft glow in the four friends' colours behind the coin. */}
          <motion.div
            aria-hidden="true"
            className="absolute size-20 rounded-full bg-[conic-gradient(from_0deg,#1aa3ad,#e0a028,#d0574e,#7f8fd6,#1aa3ad)] opacity-25 blur-2xl dark:opacity-35"
            animate={reduce ? {} : { rotate: 360, scale: phase === 'busy' ? 1.15 : 1 }}
            transition={{
              rotate: { duration: 14, ease: 'linear', repeat: Infinity },
              scale: { duration: 0.4 },
            }}
          />
          <SignInEmblem state={emblem} className="relative size-14" />
        </div>
        <div className="min-w-0" aria-live="polite">
          {phase === 'success' ? (
            <>
              <p className="font-display text-[1.6rem] leading-tight font-semibold tracking-[-0.02em]">
                You&'re in
              </p>
              <p className="text-small text-ink-muted mt-1">Opening your dashboard…</p>
            </>
          ) : saved ? (
            <>
              <p className="font-display text-[1.6rem] leading-tight font-semibold tracking-[-0.02em]">
                Welcome back
              </p>
              <p className="text-small text-ink-muted mt-1 flex flex-wrap items-center justify-center gap-x-2">
                <span className="text-ink truncate font-medium">{saved.username}</span>
                <button
                  type="button"
                  className="text-accent font-medium underline-offset-2 hover:underline"
                  onClick={forget}
                >
                  Not you?
                </button>
              </p>
            </>
          ) : (
            <>
              <p className="font-display text-[1.6rem] leading-tight font-semibold tracking-[-0.02em]">
                {greeting()}
              </p>
            </>
          )}
        </div>
      </motion.div>

      <div ref={fieldsScope} className="flex flex-col gap-4">
        <motion.div {...rise(1)}>
          <Input
            ref={identifierRef}
            className="text-center [&_input]:text-center"
            label={usePin ? 'Username' : 'Email or username'}
            name="username"
            type="text"
            inputMode={usePin ? 'text' : 'email'}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={identifier}
            onChange={(event) => {
              setIdentifier(event.target.value);
              if (phase === 'error') setPhase('idle');
            }}
            error={errors.identifier}
          />
        </motion.div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={usePin ? 'pin' : 'password'}
            className={usePin ? '[&>div]:items-center' : '[&_input]:text-center'}
            initial={reduce ? false : { opacity: 0, x: usePin ? -12 : 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: usePin ? 12 : -12 }}
            transition={{ duration: 0.18 }}
          >
            {usePin ? (
              <PinInput
                label="MPIN"
                name="mpin"
                value={pin}
                onChange={(value) => {
                  setPin(value);
                  if (phase === 'error') setPhase('idle');
                }}
                error={errors.password}
              />
            ) : (
              <PasswordField
                label="Password"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (phase === 'error') setPhase('idle');
                }}
                error={errors.password}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </div>
      <motion.div {...rise(2)}>
        <button
          type="button"
          className="text-small text-accent font-medium underline-offset-2 hover:underline"
          onClick={() => {
            setUsePin((v) => !v);
            setErrors({});
            setFailure(null);
            setPassword('');
            setPin('');
            setPhase('idle');
          }}
        >
          {usePin ? 'Use a password instead' : 'Use username and MPIN instead'}
        </button>
      </motion.div>
      <motion.div {...rise(3)}>
        <RememberSwitch on={remember} onChange={setRemember} />
      </motion.div>
      <motion.div {...rise(4)}>
        <Button
          type="submit"
          size="lg"
          fullWidth
          loading={busy}
          disabled={phase === 'success'}
          className="gloss-accent press-3d relative h-13 overflow-hidden rounded-2xl text-[1.0625rem] font-semibold"
        >
          {busy && !reduce && (
            <motion.span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-[linear-gradient(100deg,transparent,rgb(255_255_255/0.35),transparent)]"
              initial={{ x: '-100%' }}
              animate={{ x: '220%' }}
              transition={{ duration: 1.1, ease: 'easeInOut', repeat: Infinity }}
            />
          )}
          {phase === 'success' ? 'Signed in' : 'Sign in'}
        </Button>
      </motion.div>
      <AnimatePresence>
        {failure !== null && (
          <motion.div
            className="text-left"
            initial={reduce ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            <Notice>{failure}</Notice>
          </motion.div>
        )}
      </AnimatePresence>
      <motion.div {...rise(5)}>
        {member ? (
          <p className="text-caption text-ink-muted mx-auto max-w-[40ch]">
            Your moderator sends your username and a temporary MPIN. You choose your own the first time you
            sign in.
          </p>
        ) : (
          <ul className="text-caption text-ink-muted flex flex-wrap justify-center gap-x-4 gap-y-1.5">
            <li className="flex items-center gap-1.5">
              <LockKeyhole className="text-accent size-3.5 shrink-0" aria-hidden="true" />
              Encrypted connection
            </li>
            <li className="flex items-center gap-1.5">
              <ShieldCheck className="text-accent size-3.5 shrink-0" aria-hidden="true" />
              Repeated wrong attempts are slowed down
            </li>
            <li className="flex items-center gap-1.5">
              <KeyRound className="text-accent size-3.5 shrink-0" aria-hidden="true" />
              Temporary passwords must be changed
            </li>
          </ul>
        )}
      </motion.div>
    </form>
  );
}

const emptyRequest: GroupRequestInput = {
  fullName: '',
  email: '',
  groupName: '',
  message: '',
  website: '',
};

function RequestForm({ onBack }: { onBack: () => void }) {
  const [input, setInput] = useState<GroupRequestInput>(emptyRequest);
  const [errors, setErrors] = useState<Partial<Record<GroupRequestField, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState<string | null>(null);

  const update = (field: keyof GroupRequestInput, value: string) => {
    setInput((current) => ({ ...current, [field]: value }));
  };

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const local = validateGroupRequest(input);
    setErrors(local);
    setFailure(null);
    if (Object.keys(local).length > 0) return;
    setBusy(true);
    const outcome = await submitGroupRequest(input);
    setBusy(false);
    if (outcome.ok) {
      setReference(outcome.reference);
      toast('Request sent', 'success', `Reference ${outcome.reference}`);
    } else {
      setErrors(outcome.fields);
      setFailure(outcome.message ?? null);
      if (outcome.message) toast("Request wasn't sent", 'error', outcome.message);
    }
  };

  if (reference !== null) {
    return (
      <div className="flex flex-col items-start gap-4" role="status">
        <CheckCircle2 className="text-receive size-10" aria-hidden="true" />
        <div>
          <p className="font-display text-title font-semibold">Request sent</p>
          <p className="text-ink-muted mt-1">
            Reference {reference}. You&apos;ll get an email at {input.email.trim()} once it&apos;s reviewed.
            If it&apos;s approved, that email has your moderator sign-in.
          </p>
        </div>
        <Button variant="secondary" onClick={onBack} leadingIcon={<ArrowLeft className="size-4" />}>
          Back to sign in
        </Button>
      </div>
    );
  }

  const remaining = MESSAGE_LIMIT - input.message.length;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        void submit(event);
      }}
      className="relative flex flex-col gap-4"
    >
      <p className="text-ink-muted">
        The FairSplit team reviews each request and emails you. If it&apos;s approved, you become the
        group&apos;s moderator.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Your name"
          autoComplete="name"
          required
          value={input.fullName}
          onChange={(e) => {
            update('fullName', e.target.value);
          }}
          error={errors.fullName}
        />
        <Input
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          value={input.email}
          onChange={(e) => {
            update('email', e.target.value);
          }}
          error={errors.email}
        />
      </div>
      <Input
        label="Group name"
        placeholder="Flat 4B, Koramangala"
        required
        value={input.groupName}
        onChange={(e) => {
          update('groupName', e.target.value);
        }}
        error={errors.groupName}
      />
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor="request-message" className="text-small text-ink font-medium">
            Message for the reviewer <span className="text-ink-muted font-normal">(optional)</span>
          </label>
          <span
            className={
              remaining < 100
                ? 'text-caption text-pending tabular-nums'
                : 'text-caption text-ink-muted tabular-nums'
            }
            aria-live="polite"
          >
            {remaining} left
          </span>
        </div>
        <textarea
          id="request-message"
          rows={3}
          maxLength={MESSAGE_LIMIT}
          placeholder="Who the group is for, or anything else that helps."
          aria-invalid={errors.message !== undefined}
          aria-describedby={errors.message !== undefined ? 'request-message-error' : undefined}
          value={input.message}
          onChange={(e) => {
            update('message', e.target.value);
          }}
          className="rounded-control border-line-strong bg-surface text-body focus:border-accent focus:ring-accent-soft border px-3.5 py-2.5 outline-none focus:ring-2"
        />
        {errors.message !== undefined && (
          <p id="request-message-error" className="text-small text-owe">
            {errors.message}
          </p>
        )}
      </div>
      {/* Honeypot: hidden from people and assistive tech; bots tend to fill it. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Website
          <input
            tabIndex={-1}
            autoComplete="off"
            value={input.website}
            onChange={(e) => {
              update('website', e.target.value);
            }}
          />
        </label>
      </div>
      <Button type="submit" size="lg" fullWidth loading={busy}>
        Send request
      </Button>
      {failure !== null && <Notice>{failure}</Notice>}
      <Button variant="ghost" onClick={onBack} leadingIcon={<ArrowLeft className="size-4" />}>
        Back to sign in
      </Button>
    </form>
  );
}

export function AuthPanel({
  view,
  onViewChange,
}: {
  view: AuthView;
  onViewChange: (view: AuthView) => void;
}) {
  if (view === 'request') {
    return (
      <RequestForm
        onBack={() => {
          onViewChange('member');
        }}
      />
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <RoleSwitch value={view} onChange={onViewChange} />
      <SignIn kind={view} />
      <div className="border-line text-small text-ink-muted flex flex-wrap items-center justify-center gap-x-3 gap-y-2 border-t pt-4">
        <span>Starting a new flat or hostel group?</span>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            onViewChange('request');
          }}
        >
          Request a group
        </Button>
      </div>
    </div>
  );
}
