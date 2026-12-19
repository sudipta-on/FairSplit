import { useId, useState, type ChangeEvent } from 'react';
import { cn } from '@/lib/cn';

export interface PinInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  length?: number;
  error?: string | undefined;
  /** 'current-password' for login, 'new-password' when choosing a PIN. */
  autoComplete?: 'current-password' | 'new-password' | 'one-time-code';
  autoFocus?: boolean;
  disabled?: boolean;
  name?: string;
}

/**
 * A single real password input (so autofill, paste, screen readers and password managers work)
 * laid transparently over decorative digit boxes.
 */
export function PinInput({
  label,
  value,
  onChange,
  length = 6,
  error,
  autoComplete = 'current-password',
  autoFocus = false,
  disabled = false,
  name,
}: PinInputProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const [focused, setFocused] = useState(false);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onChange(event.target.value.replace(/\D/g, '').slice(0, length));
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-small text-ink font-medium">
        {label}
      </label>
      <div className="relative w-fit">
        <div className="flex gap-2" aria-hidden="true">
          {Array.from({ length }, (_, index) => {
            const filled = index < value.length;
            const active = focused && index === Math.min(value.length, length - 1);
            return (
              <div
                key={index}
                className={cn(
                  'rounded-control bg-surface flex size-12 items-center justify-center border transition-colors duration-150',
                  error !== undefined
                    ? 'border-owe'
                    : active
                      ? 'border-accent ring-accent-soft ring-2'
                      : 'border-line-strong',
                )}
              >
                {filled && <span className="bg-ink size-2.5 rounded-full" />}
              </div>
            );
          })}
        </div>
        <input
          id={id}
          name={name}
          type="password"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={autoComplete}
          // No maxLength: it would truncate a pasted "98 76 54" before spaces are stripped.
          // handleChange enforces the length after sanitising instead.
          value={value}
          onChange={handleChange}
          onFocus={() => {
            setFocused(true);
          }}
          onBlur={() => {
            setFocused(false);
          }}
          // eslint-disable-next-line jsx-a11y/no-autofocus -- used only on single-purpose PIN screens
          autoFocus={autoFocus}
          disabled={disabled}
          aria-invalid={error !== undefined || undefined}
          aria-describedby={error !== undefined ? errorId : undefined}
          className="absolute inset-0 h-full w-full cursor-text bg-transparent text-transparent caret-transparent opacity-[0.01] outline-none"
        />
      </div>
      {error !== undefined && (
        <p id={errorId} className="text-small text-owe">
          {error}
        </p>
      )}
    </div>
  );
}
