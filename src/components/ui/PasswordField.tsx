import { forwardRef, useId, useState, type InputHTMLAttributes, type KeyboardEvent } from 'react';
import { Check, Eye, EyeOff, TriangleAlert, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { fieldShell } from './Input';

export interface PasswordFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'type'> {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
}

/** Password input with a show/hide button and a Caps Lock warning. */
export const PasswordField = forwardRef<HTMLInputElement, PasswordFieldProps>(function PasswordField(
  { label, hint, error, className, onKeyUp, onBlur, ...rest },
  ref,
) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const errorId = error !== undefined ? `${id}-error` : undefined;
  const hintId = hint !== undefined ? `${id}-hint` : undefined;
  const capsId = capsLock ? `${id}-caps` : undefined;
  const describedBy = [errorId, capsId, hintId].filter(Boolean).join(' ') || undefined;

  const checkCaps = (event: KeyboardEvent<HTMLInputElement>) => {
    setCapsLock(event.getModifierState('CapsLock'));
  };

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-small text-ink font-medium">
        {label}
      </label>
      <div className={cn(fieldShell, 'pr-1.5', error !== undefined ? 'border-owe' : 'border-line-strong')}>
        <input
          ref={ref}
          id={id}
          type={visible ? 'text' : 'password'}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={error !== undefined || undefined}
          aria-describedby={describedBy}
          onKeyUp={(event) => {
            checkCaps(event);
            onKeyUp?.(event);
          }}
          onKeyDown={checkCaps}
          onBlur={(event) => {
            setCapsLock(false);
            onBlur?.(event);
          }}
          className="text-body text-ink placeholder:text-ink-subtle h-full w-full min-w-0 bg-transparent outline-none"
          {...rest}
        />
        <button
          type="button"
          onClick={() => {
            setVisible((value) => !value);
          }}
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          aria-pressed={visible}
          className="text-ink-muted hover:bg-surface-sunken hover:text-ink flex size-9 shrink-0 items-center justify-center rounded-[0.625rem]"
        >
          {visible ? (
            <EyeOff className="size-[1.125rem]" aria-hidden="true" />
          ) : (
            <Eye className="size-[1.125rem]" aria-hidden="true" />
          )}
        </button>
      </div>
      {capsLock && (
        <p id={capsId} className="text-small text-pending flex items-center gap-1.5">
          <TriangleAlert className="size-4" aria-hidden="true" />
          Caps Lock is on
        </p>
      )}
      {error !== undefined && (
        <p id={errorId} className="text-small text-owe">
          {error}
        </p>
      )}
      {hint !== undefined && (
        <p id={hintId} className="text-small text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
});

export interface PasswordRule {
  label: string;
  met: boolean;
}

export function passwordRules(password: string, minLength: number): PasswordRule[] {
  return [
    { label: `At least ${String(minLength)} characters`, met: password.length >= minLength },
    { label: 'Upper and lower case letters', met: /[a-z]/.test(password) && /[A-Z]/.test(password) },
    { label: 'At least one number', met: /\d/.test(password) },
    { label: 'At least one symbol', met: /[^A-Za-z0-9]/.test(password) },
  ];
}

/** 0–4, from the rules met plus a bonus for extra length. */
export function passwordScore(password: string, minLength: number): number {
  if (password.length === 0) return 0;
  const met = passwordRules(password, minLength).filter((rule) => rule.met).length;
  const bonus = password.length >= minLength + 4 ? 1 : 0;
  return Math.min(4, Math.max(1, met - 1 + bonus));
}

const strength = [
  { label: '', bar: '' },
  { label: 'Weak', bar: 'bg-owe' },
  { label: 'Fair', bar: 'bg-pending-fill' },
  { label: 'Good', bar: 'bg-chart-1' },
  { label: 'Strong', bar: 'bg-receive' },
] as const;

/** Strength meter, rule checklist and a live "passwords match" line. */
export function PasswordChecklist({
  password,
  confirm,
  minLength,
}: {
  password: string;
  confirm: string;
  minLength: number;
}) {
  const score = passwordScore(password, minLength);
  const level = strength[score] ?? strength[0];
  const rules = passwordRules(password, minLength);
  const matches = confirm.length > 0 && confirm === password;

  return (
    <div className="bg-surface-sunken rounded-control flex flex-col gap-3 p-3.5">
      <div>
        <div className="flex items-center justify-between">
          <span className="text-small font-medium">Password strength</span>
          <span className="text-small text-ink-muted" aria-live="polite">
            {level.label === '' ? 'Not set' : level.label}
          </span>
        </div>
        <div className="mt-2 grid grid-cols-4 gap-1" aria-hidden="true">
          {[1, 2, 3, 4].map((step) => (
            <span
              key={step}
              className={cn(
                'h-1.5 rounded-full transition-colors duration-300',
                step <= score ? level.bar : 'bg-line-strong',
              )}
            />
          ))}
        </div>
      </div>
      <ul className="text-small grid gap-1.5 sm:grid-cols-2">
        {rules.map((rule) => (
          <li
            key={rule.label}
            className={cn('flex items-center gap-2', rule.met ? 'text-ink' : 'text-ink-muted')}
          >
            <span
              className={cn(
                'flex size-4 shrink-0 items-center justify-center rounded-full',
                rule.met ? 'bg-receive text-surface' : 'border-line-strong border',
              )}
              aria-hidden="true"
            >
              {rule.met && <Check className="size-3" strokeWidth={3} />}
            </span>
            {rule.label}
            <span className="sr-only">{rule.met ? ', done' : ', not yet'}</span>
          </li>
        ))}
      </ul>
      {confirm.length > 0 && (
        <p
          className={cn(
            'text-small flex items-center gap-2 font-medium',
            matches ? 'text-receive' : 'text-owe',
          )}
          aria-live="polite"
        >
          {matches ? (
            <Check className="size-4" aria-hidden="true" />
          ) : (
            <X className="size-4" aria-hidden="true" />
          )}
          {matches ? 'Passwords match' : "Passwords don't match yet"}
        </p>
      )}
    </div>
  );
}
