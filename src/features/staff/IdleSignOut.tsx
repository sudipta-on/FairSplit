import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import {
  idleState,
  lastActivity,
  markActivity,
  rememberDevice,
  storedSessionEmail,
  subscribeSession,
  WARNING_MS,
  type IdleState,
} from '@/services/staffSession';

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
/** Don't write to localStorage on every keystroke. */
const WRITE_EVERY_MS = 10_000;

/**
 * Signs people out after 5 minutes without activity, with a 1-minute countdown first. Skipped for
 * "Remember me", except in the admin console.
 * Mounted once for the whole app, so it also runs on the home page while someone is signed in.
 */
export function IdleSignOut() {
  const email = useSyncExternalStore(subscribeSession, storedSessionEmail, () => null);
  const signedIn = email !== null;
  const queryClient = useQueryClient();
  const [state, setState] = useState<IdleState>({ phase: 'active' });
  const warning = state.phase === 'warning';
  const lastWrite = useRef(0);
  const signingOut = useRef(false);

  const signOut = useCallback(
    async (reason: 'idle' | 'manual') => {
      if (signingOut.current) return;
      signingOut.current = true;
      const { signOutStaff } = await import('@/services/staffAuth');
      await signOutStaff().catch(() => undefined);
      queryClient.clear();
      setState({ phase: 'active' });
      signingOut.current = false;
      if (reason === 'idle')
        toast('Signed out after 6 minutes of inactivity', 'info', 'Sign in again to continue.');
      else toast('Signed out', 'info');
      // Signed-in pages can't show anything once signed out; send them to sign-in.
      const path = window.location.pathname;
      if (path.startsWith('/admin') || path.startsWith('/moderator'))
        window.location.assign('/?signin=staff');
      else if (path === '/me' || path.startsWith('/me/')) window.location.assign('/?signin=member');
    },
    [queryClient],
  );

  // Record activity. While the warning shows, only "Stay signed in" counts.
  useEffect(() => {
    if (!signedIn) return;
    if (lastActivity() === null) markActivity();
    const onActivity = () => {
      if (warning) return;
      const now = Date.now();
      if (now - lastWrite.current < WRITE_EVERY_MS) return;
      lastWrite.current = now;
      markActivity(now);
    };
    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, onActivity, { passive: true });
    return () => {
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, onActivity);
    };
  }, [signedIn, warning]);

  // One clock for every tab: read the shared timestamp each second (also catches sleep and reloads).
  useEffect(() => {
    if (!signedIn) return;
    const tick = () => {
      // "Remember me" skips the inactivity sign-out, except in the admin console.
      if (rememberDevice() && !window.location.pathname.startsWith('/admin')) {
        if (Date.now() - (lastActivity() ?? 0) > WRITE_EVERY_MS) markActivity();
        setState({ phase: 'active' });
        return;
      }
      const last = lastActivity() ?? Date.now();
      const next = idleState(last, Date.now());
      if (next.phase === 'expired') void signOut('idle');
      else setState(next);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => {
      window.clearInterval(id);
    };
  }, [signedIn, signOut]);

  if (!signedIn || state.phase !== 'warning') return null;
  return (
    <IdleWarning
      secondsLeft={state.secondsLeft}
      onStay={() => {
        lastWrite.current = Date.now();
        markActivity();
        setState({ phase: 'active' });
        toast('You’re still signed in', 'success');
      }}
      onSignOut={() => void signOut('manual')}
    />
  );
}

function IdleWarning({
  secondsLeft,
  onStay,
  onSignOut,
}: {
  secondsLeft: number;
  onStay: () => void;
  onSignOut: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const stayRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    // The safe choice gets focus, so Enter or Space keeps the session.
    stayRef.current?.focus();
    return () => {
      dialog?.close();
    };
  }, []);

  const total = WARNING_MS / 1000;
  const radius = 26;
  const circumference = 2 * Math.PI * radius;

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-labelledby="idle-title"
      aria-describedby="idle-description"
      onCancel={(event) => {
        // Escape means "I'm here".
        event.preventDefault();
        onStay();
      }}
      className="bg-surface text-ink rounded-sheet shadow-float m-auto w-[min(26rem,calc(100vw-2rem))] p-6 backdrop:bg-black/50 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex items-start gap-4">
        <div className="relative grid size-16 shrink-0 place-items-center">
          <svg viewBox="0 0 64 64" className="absolute inset-0 -rotate-90" aria-hidden="true">
            <circle
              cx="32"
              cy="32"
              r={radius}
              fill="none"
              strokeWidth="5"
              className="stroke-surface-sunken"
            />
            <circle
              cx="32"
              cy="32"
              r={radius}
              fill="none"
              strokeWidth="5"
              strokeLinecap="round"
              className="stroke-pending transition-[stroke-dashoffset] duration-1000 ease-linear"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - secondsLeft / total)}
            />
          </svg>
          <span className="font-display text-title font-semibold tabular-nums" aria-hidden="true">
            {secondsLeft}
          </span>
        </div>
        <div className="min-w-0">
          <h2 id="idle-title" className="font-display text-title flex items-center gap-2 font-semibold">
            <Clock className="text-pending size-4" aria-hidden="true" />
            Still there?
          </h2>
          <p id="idle-description" className="text-small text-ink-muted mt-1">
            You haven&apos;t done anything for 5 minutes. For security you&apos;ll be signed out in{' '}
            <span className="text-ink font-semibold tabular-nums">{secondsLeft}</span>{' '}
            {secondsLeft === 1 ? 'second' : 'seconds'}.
          </p>
        </div>
      </div>
      {/* Announce only at a few points, not every second. */}
      <p className="sr-only" aria-live="assertive">
        {secondsLeft === 60 || secondsLeft === 30 || secondsLeft === 10
          ? `${String(secondsLeft)} seconds left`
          : ''}
      </p>
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="ghost" onClick={onSignOut}>
          Sign out now
        </Button>
        <Button ref={stayRef} onClick={onStay}>
          Stay signed in
        </Button>
      </div>
    </dialog>
  );
}
