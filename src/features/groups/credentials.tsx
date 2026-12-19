/**
 * Pieces shared by the moderator and admin screens that hand out or reset sign-ins:
 *
 *   CredentialsCard   shows a new username + temporary MPIN once, with Copy and WhatsApp share
 *   ConfirmIdentity   step two of a sensitive action: the caller types their own password or MPIN,
 *                     which the server checks before doing anything
 */
import { useState, type SyntheticEvent } from 'react';
import { Check, Copy, KeyRound, MessageCircle, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { PasswordField } from '@/components/ui/PasswordField';
import { toast } from '@/components/ui/Toast';
import type { LoginResult } from './api';

const signInLink = () => `${window.location.origin}/?signin=member`;

/** The message a moderator sends: who it's for, the username, the temporary MPIN and the link. */
export function credentialsMessage(name: string, groupName: string, login: LoginResult): string {
  return [
    `Hi ${name}, here is your FairSplit sign-in for ${groupName}.`,
    '',
    `Username: ${login.username}`,
    login.pin ? `Temporary MPIN: ${login.pin}` : null,
    '',
    `Sign in at ${signInLink()} (choose Member).`,
    login.pin ? 'You will choose your own 6-digit MPIN after signing in.' : null,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function whatsappUrl(message: string) {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function CredentialsCard({
  name,
  groupName,
  login,
  onDone,
}: {
  name: string;
  groupName: string;
  login: LoginResult;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const message = credentialsMessage(name, groupName, login);
  const canShare = typeof navigator.share === 'function';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      toast('Copied', 'success', 'Paste it into a message to send it.');
    } catch {
      toast("Couldn't copy", 'error', 'Select the details and copy them by hand.');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {login.method === 'password' ? (
        <p className="text-body">
          {name} signs in with a password. A temporary password is on its way to their email; they choose a
          new one when they sign in.
        </p>
      ) : login.pin ? (
        <p className="text-body">
          Send these to {name}. The MPIN works once: they choose their own straight after signing in.
          It&apos;s shown only now.
        </p>
      ) : login.emailed ? (
        <p className="text-body">
          {name}&apos;s username and a temporary MPIN are on their way to their email.
        </p>
      ) : (
        <p className="text-body">{name} already has their own MPIN and signs in with this username.</p>
      )}

      <dl className="bg-surface-sunken rounded-control divide-line divide-y">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <dt className="text-small text-ink-muted">Username</dt>
          <dd className="tabular font-semibold">{login.username}</dd>
        </div>
        {login.pin && (
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <dt className="text-small text-ink-muted flex items-center gap-1.5">
              <KeyRound className="size-4" aria-hidden="true" />
              Temporary MPIN
            </dt>
            <dd className="tabular text-h3 font-semibold tracking-[0.2em]">{login.pin}</dd>
          </div>
        )}
      </dl>

      {login.method === 'pin' && (
        <div className="grid gap-2 sm:grid-cols-2">
          <Button
            variant="secondary"
            leadingIcon={copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            onClick={() => void copy()}
          >
            {copied ? 'Copied' : 'Copy details'}
          </Button>
          <Button
            variant="secondary"
            leadingIcon={<MessageCircle className="size-4" />}
            onClick={() => {
              window.open(whatsappUrl(message), '_blank', 'noopener,noreferrer');
            }}
          >
            Share on WhatsApp
          </Button>
          {canShare && (
            <Button
              variant="ghost"
              className="sm:col-span-2"
              leadingIcon={<Share2 className="size-4" />}
              onClick={() => {
                navigator.share({ text: message }).catch(() => undefined);
              }}
            >
              Share another way
            </Button>
          )}
        </div>
      )}
      <Button size="lg" fullWidth onClick={onDone}>
        Done
      </Button>
    </div>
  );
}

/**
 * Asks the signed-in person to type their own password (or MPIN) again. `onConfirm` sends it to the
 * server, which checks it before doing anything; nothing is decided here in the browser.
 */
export function ConfirmIdentity({
  title,
  description,
  confirmLabel,
  danger = false,
  pending,
  error,
  onConfirm,
  onCancel,
  children,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  pending: boolean;
  error: string | null;
  onConfirm: (secret: string) => void;
  onCancel: () => void;
  children?: React.ReactNode;
}) {
  const [secret, setSecret] = useState('');
  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (secret.length > 0) onConfirm(secret);
  };
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <div>
        <p className="font-semibold">{title}</p>
        <p className="text-small text-ink-muted mt-1">{description}</p>
      </div>
      {children}
      <PasswordField
        label="Your password or MPIN"
        autoComplete="current-password"
        value={secret}
        error={error ?? undefined}
        hint="To keep accounts safe, confirm it's you before this change."
        onChange={(event) => {
          setSecret(event.target.value);
        }}
      />
      <div className="grid gap-2 sm:grid-cols-2">
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant={danger ? 'danger' : 'primary'}
          loading={pending}
          disabled={secret.length === 0}
        >
          {confirmLabel}
        </Button>
      </div>
    </form>
  );
}
