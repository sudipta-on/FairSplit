/**
 * Account settings rows for signing in and being reached: MPIN, password, email and contact
 * details. Each row shows where things stand and opens its form only when asked.
 *
 * Every change is confirmed on the server (account-actions) with the person's current password or
 * MPIN, whichever they use. These forms only give early feedback; the server checks everything again.
 */
import { useEffect, useState, type ReactNode, type SyntheticEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, CircleDashed, KeyRound, Mail, MailCheck, Phone, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { PasswordChecklist, PasswordField } from '@/components/ui/PasswordField';
import { PinInput } from '@/components/ui/PinInput';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import { pinProblem } from '@/lib/pin';
import { MIN_PASSWORD_LENGTH, passwordProblem } from '@/services/staffAuth';
import {
  cancelEmailChange,
  confirmEmailChange,
  groupKeys,
  resendEmailCode,
  setOwnPassword,
  setOwnPin,
  startEmailChange,
  updateContact,
  type Account,
} from '@/features/groups/api';

const message = (error: unknown) => (error instanceof Error ? error.message : 'Try again.');

/**
 * One setting: an icon, what it is, where it stands, and a button that opens its form below.
 * `open` can be forced (e.g. an email waiting for its code).
 */
export function SettingRow({
  icon,
  title,
  status,
  description,
  action,
  open,
  onToggle,
  children,
}: {
  icon: ReactNode;
  title: string;
  status?: ReactNode;
  description: ReactNode;
  action?: string;
  open?: boolean;
  onToggle?: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="px-5 py-5 md:px-6">
      <div className="flex items-start gap-3.5">
        <span className="bg-accent-soft text-accent grid size-9 shrink-0 place-items-center rounded-full [&_svg]:size-4">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h3 className="font-semibold">{title}</h3>
            {status}
          </div>
          <p className="text-small text-ink-muted mt-0.5">{description}</p>
        </div>
        {action !== undefined && onToggle && (
          <Button
            size="sm"
            variant={open ? 'ghost' : 'secondary'}
            className="shrink-0"
            aria-expanded={open}
            onClick={onToggle}
          >
            {open ? 'Cancel' : action}
          </Button>
        )}
      </div>
      {open && children !== undefined && <div className="mt-5 md:pl-[3.125rem]">{children}</div>}
    </div>
  );
}

export function StatusBadge({ on, onLabel, offLabel }: { on: boolean; onLabel: string; offLabel: string }) {
  return (
    <Badge tone={on ? 'receive' : 'neutral'}>
      <span className="inline-flex items-center gap-1">
        {on ? (
          <CircleCheck className="size-3" aria-hidden="true" />
        ) : (
          <CircleDashed className="size-3" aria-hidden="true" />
        )}
        {on ? onLabel : offLabel}
      </span>
    </Badge>
  );
}

/** The "current password or MPIN" field every change starts with. */
function CurrentSecret({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
}) {
  return (
    <PasswordField
      label="Current password or MPIN"
      hint="Whichever you signed in with."
      autoComplete="current-password"
      value={value}
      error={error}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  );
}

const formClass = 'flex max-w-md flex-col gap-4';

/** Set an MPIN (if the account has none) or change it. Not offered to the platform administrator. */
export function MpinSetting({ account }: { account: Account }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ current?: string; pin?: string; confirm?: string }>({});
  const reset = () => {
    setCurrent('');
    setPin('');
    setConfirm('');
    setErrors({});
  };

  const save = useMutation({
    mutationFn: () => setOwnPin(current, pin),
    onSuccess: async (username) => {
      reset();
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: groupKeys.account });
      toast(
        account.hasPin ? 'MPIN changed' : 'MPIN set',
        'success',
        username !== null
          ? `Sign in with @${username} and this MPIN, or keep using your password.`
          : 'Use it next time you sign in.',
      );
    },
    onError: (error) => {
      setErrors({ current: message(error) });
      toast("MPIN wasn't saved", 'error', message(error));
    },
  });

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next: typeof errors = {};
    if (current === '') next.current = 'Enter your current password or MPIN.';
    const issue = pinProblem(pin);
    if (issue !== undefined) next.pin = issue;
    else if (confirm !== pin) next.confirm = "The two MPINs don't match.";
    setErrors(next);
    if (Object.keys(next).length === 0) save.mutate();
  };

  return (
    <SettingRow
      icon={<KeyRound />}
      title="MPIN"
      status={<StatusBadge on={account.hasPin} onLabel="On" offLabel="Not set" />}
      description="A 6-digit code for quick sign-in with your username."
      action={account.hasPin ? 'Change' : 'Set up'}
      open={open}
      onToggle={() => {
        reset();
        setOpen(!open);
      }}
    >
      <form noValidate onSubmit={submit} className={formClass}>
        <CurrentSecret value={current} onChange={setCurrent} error={errors.current} />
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
        <Button type="submit" className="self-start" loading={save.isPending}>
          {account.hasPin ? 'Change MPIN' : 'Set MPIN'}
        </Button>
      </form>
    </SettingRow>
  );
}

/** Set or change the password. Members who only had an MPIN can add one and sign in with either. */
export function PasswordSetting({ account }: { account: Account }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ current?: string; password?: string }>({});
  const reset = () => {
    setCurrent('');
    setPassword('');
    setConfirm('');
    setErrors({});
  };

  const save = useMutation({
    mutationFn: () => setOwnPassword(current, password),
    onSuccess: () => {
      reset();
      setOpen(false);
      toast('Password saved', 'success', 'Use it next time you sign in.');
    },
    onError: (error) => {
      setErrors({ current: message(error) });
      toast("Password wasn't saved", 'error', message(error));
    },
  });

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next: typeof errors = {};
    if (current === '') next.current = 'Enter your current password or MPIN.';
    const issue = passwordProblem(password, confirm);
    if (issue !== undefined) next.password = issue;
    setErrors(next);
    if (Object.keys(next).length === 0) save.mutate();
  };

  return (
    <SettingRow
      icon={<ShieldCheck />}
      title="Password"
      description={
        account.hasPin
          ? 'Sign in with your username and a password when you prefer. Your MPIN keeps working.'
          : 'The password you sign in with. At least 12 characters, mixed case, a number and a symbol.'
      }
      action={account.hasPin ? 'Set or change' : 'Change'}
      open={open}
      onToggle={() => {
        reset();
        setOpen(!open);
      }}
    >
      <form noValidate onSubmit={submit} className={formClass}>
        <CurrentSecret value={current} onChange={setCurrent} error={errors.current} />
        <PasswordField
          label="New password"
          autoComplete="new-password"
          value={password}
          error={errors.password}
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
        />
        <PasswordChecklist password={password} confirm={confirm} minLength={MIN_PASSWORD_LENGTH} />
        <Button type="submit" className="self-start" loading={save.isPending}>
          Save password
        </Button>
      </form>
    </SettingRow>
  );
}

const RESEND_AFTER = 45;

/**
 * Add or change the email: a code goes to the new address, and the change happens once it is
 * entered. A change waiting for its code comes back from the server, so leaving the page (to read
 * the email) and coming back lands on the code step again.
 */
export function EmailSetting({ account }: { account: Account }) {
  const queryClient = useQueryClient();
  const pending = account.pendingEmail;
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [current, setCurrent] = useState('');
  const [code, setCode] = useState('');
  const [errors, setErrors] = useState<{ email?: string; current?: string; code?: string }>({});
  const [cooldown, setCooldown] = useState(0);
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setCooldown(cooldown - 1);
    }, 1000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [cooldown]);
  const refresh = () => queryClient.invalidateQueries({ queryKey: groupKeys.account });

  const start = useMutation({
    mutationFn: () => startEmailChange(current, email.trim().toLowerCase()),
    onSuccess: async (sent) => {
      setCurrent('');
      setErrors({});
      setCode('');
      setCooldown(RESEND_AFTER);
      await refresh();
      toast(
        sent ? 'Code sent' : 'Code on its way',
        sent ? 'success' : 'warning',
        sent
          ? `Check ${email.trim()} for a 6-digit code. Look in spam if it isn’t there in a minute.`
          : 'The email is queued and should arrive shortly. Check your inbox and spam folder.',
      );
    },
    onError: (error) => {
      setErrors({ email: message(error) });
      toast("Code wasn't sent", 'error', message(error));
    },
  });

  const resend = useMutation({
    mutationFn: resendEmailCode,
    onSuccess: async () => {
      setCode('');
      setErrors({});
      setCooldown(RESEND_AFTER);
      await refresh();
      toast('New code sent', 'success', 'Only the newest code works. Check spam too.');
    },
    onError: (error) => {
      toast("Code wasn't sent", 'error', message(error));
    },
  });

  const cancel = useMutation({
    mutationFn: cancelEmailChange,
    onSuccess: async () => {
      setCode('');
      setErrors({});
      await refresh();
    },
  });

  const confirmCode = useMutation({
    mutationFn: () => confirmEmailChange(code),
    onSuccess: async (saved) => {
      setCode('');
      setEmail('');
      setOpen(false);
      await refresh();
      toast('Email saved', 'success', `${saved ?? 'Your new address'} is now on your account.`);
    },
    onError: async (error) => {
      setErrors({ code: message(error) });
      await refresh();
    },
  });

  const expires = pending ? new Date(pending.expiresAt) : null;
  const showForm = open || pending !== null;

  return (
    <SettingRow
      icon={account.email !== null ? <MailCheck /> : <Mail />}
      title="Email"
      status={
        pending ? (
          <Badge tone="pending">Waiting for code</Badge>
        ) : (
          <StatusBadge on={account.email !== null} onLabel="Verified" offLabel="Not added" />
        )
      }
      description={
        account.email !== null
          ? `${account.email}. Used for sign-in help and to sign in with a password.`
          : 'Add an email to get sign-in help and to sign in with it.'
      }
      {...(pending === null ? { action: account.email === null ? 'Add email' : 'Change' } : {})}
      open={showForm}
      onToggle={() => {
        setErrors({});
        setOpen(!open);
      }}
    >
      {pending === null ? (
        <form
          noValidate
          className={formClass}
          onSubmit={(event) => {
            event.preventDefault();
            const next: typeof errors = {};
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'Enter a valid email address.';
            if (current === '') next.current = 'Enter your current password or MPIN.';
            setErrors(next);
            if (Object.keys(next).length === 0) start.mutate();
          }}
        >
          <Input
            label={account.email === null ? 'Email address' : 'New email address'}
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            error={errors.email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
          />
          <CurrentSecret value={current} onChange={setCurrent} error={errors.current} />
          <Button type="submit" className="self-start" loading={start.isPending}>
            Send code
          </Button>
        </form>
      ) : (
        <form
          noValidate
          className={formClass}
          onSubmit={(event) => {
            event.preventDefault();
            if (code.length !== 6) setErrors({ code: 'Enter the 6-digit code.' });
            else confirmCode.mutate();
          }}
        >
          <div className="bg-surface-sunken rounded-control text-small px-3.5 py-3">
            We sent a 6-digit code to <strong className="font-semibold break-all">{pending.email}</strong>
            {expires !== null &&
              `. It works until ${expires.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`}
            . Not there? Check spam, or send a new one.
          </div>
          <PinInput
            label="Code from the email"
            autoComplete="one-time-code"
            value={code}
            onChange={setCode}
            error={errors.code}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={confirmCode.isPending}>
              Confirm email
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={cooldown > 0}
              loading={resend.isPending}
              onClick={() => {
                resend.mutate();
              }}
            >
              {cooldown > 0 ? `Send a new code (${String(cooldown)}s)` : 'Send a new code'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              loading={cancel.isPending}
              onClick={() => {
                cancel.mutate();
              }}
            >
              Use a different email
            </Button>
          </div>
        </form>
      )}
    </SettingRow>
  );
}

const PHONE = /^\+?[0-9][0-9 ]{6,15}$/;

/** Phone number, and whether the group's members list shows the phone and email. */
export function ContactSetting({ account }: { account: Account }) {
  const queryClient = useQueryClient();
  const [phone, setPhone] = useState(account.phone ?? '');
  const [share, setShare] = useState(account.shareContact);
  const clean = phone.trim();
  const problem =
    clean !== '' && !PHONE.test(clean) ? 'Enter a phone number like +91 98765 43210.' : undefined;
  const changed = clean !== (account.phone ?? '') || share !== account.shareContact;

  const save = useMutation({
    mutationFn: () => updateContact(clean, share),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: groupKeys.account });
      await queryClient.invalidateQueries({ queryKey: ['directory'] });
      toast(
        'Contact details saved',
        'success',
        share ? 'Your group can see your phone and email.' : 'Your contact details stay private.',
      );
    },
    onError: (error) => {
      toast("Contact details weren't saved", 'error', message(error));
    },
  });

  return (
    <SettingRow
      icon={<Phone />}
      title="Phone and visibility"
      status={<StatusBadge on={account.shareContact} onLabel="Shared with group" offLabel="Private" />}
      description="Your group always sees your name, avatar and role. Phone and email only if you share them."
      open
    >
      <form
        noValidate
        className={formClass}
        onSubmit={(event) => {
          event.preventDefault();
          if (problem === undefined) save.mutate();
        }}
      >
        <Input
          label="Phone number"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="+91 98765 43210"
          maxLength={17}
          value={phone}
          error={problem}
          onChange={(event) => {
            setPhone(event.target.value);
          }}
        />
        <label
          className={cn(
            'rounded-control border-line flex cursor-pointer items-start gap-3 border p-3.5 transition-colors',
            share && 'border-accent bg-accent-soft/40',
          )}
        >
          <input
            type="checkbox"
            className="accent-accent mt-0.5 size-5 shrink-0"
            checked={share}
            onChange={(event) => {
              setShare(event.target.checked);
            }}
          />
          <span className="text-small">
            Show my phone and email to people in my groups
            <span className="text-ink-muted block">
              They appear in the Members tab with call and email links.
            </span>
          </span>
        </label>
        <Button
          type="submit"
          className="self-start"
          disabled={!changed || problem !== undefined}
          loading={save.isPending}
        >
          Save contact details
        </Button>
      </form>
    </SettingRow>
  );
}
