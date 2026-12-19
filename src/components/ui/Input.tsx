import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  hint?: string;
  error?: string | undefined;
  /** Rendered inside the field on the left, e.g. "₹". */
  leading?: ReactNode;
}

export const fieldShell =
  'flex h-12 items-center gap-2 rounded-control border bg-surface px-3.5 transition-colors duration-150 ' +
  'focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-soft';

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, leading, className, ...rest },
  ref,
) {
  const id = useId();
  const hintId = hint !== undefined ? `${id}-hint` : undefined;
  const errorId = error !== undefined ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-small text-ink font-medium">
        {label}
      </label>
      <div className={cn(fieldShell, error !== undefined ? 'border-owe' : 'border-line-strong')}>
        {leading !== undefined && <span className="text-ink-muted">{leading}</span>}
        <input
          ref={ref}
          id={id}
          aria-invalid={error !== undefined || undefined}
          aria-describedby={describedBy}
          className="text-body text-ink placeholder:text-ink-subtle h-full w-full min-w-0 bg-transparent outline-none"
          {...rest}
        />
      </div>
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
