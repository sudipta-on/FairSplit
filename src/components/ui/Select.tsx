import { useId, type ChangeEvent, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { fieldShell } from './Input';
import { Listbox } from './Listbox';

/** Mouse-and-keyboard screens get the styled list; touch screens keep the OS picker. */
const POINTER_QUERY = '(min-width: 48rem) and (pointer: fine)';

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  label: string;
  hint?: string;
  error?: string | undefined;
  options: readonly { value: string; label: string }[];
}

/**
 * A dropdown styled like Input. With a mouse it is a styled list (Listbox); on phones it stays a
 * native select, so people get the OS picker. Either way onChange receives `event.target.value`.
 */
export function Select({ label, hint, error, options, className, ...rest }: SelectProps) {
  const id = useId();
  const labelId = `${id}-label`;
  const hintId = hint !== undefined ? `${id}-hint` : undefined;
  const errorId = error !== undefined ? `${id}-error` : undefined;
  const styled = useMediaQuery(POINTER_QUERY);
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label id={labelId} htmlFor={id} className="text-small text-ink font-medium">
        {label}
      </label>
      {styled ? (
        <Listbox
          id={id}
          labelledBy={labelId}
          describedBy={describedBy}
          invalid={error !== undefined}
          value={typeof rest.value === 'string' ? rest.value : String(rest.value ?? '')}
          options={options}
          disabled={rest.disabled}
          onChange={(value) => {
            // Callers read event.target.value, as with the native select.
            rest.onChange?.({
              target: { value },
              currentTarget: { value },
            } as unknown as ChangeEvent<HTMLSelectElement>);
          }}
          buttonClassName={cn(
            fieldShell,
            'text-body text-ink hover:border-accent/60 focus-visible:border-accent focus-visible:ring-accent-soft cursor-pointer focus-visible:ring-2 aria-expanded:border-accent aria-expanded:ring-2 aria-expanded:ring-accent-soft',
            error !== undefined ? 'border-owe' : 'border-line-strong',
          )}
        />
      ) : (
        <div
          className={cn(fieldShell, 'relative', error !== undefined ? 'border-owe' : 'border-line-strong')}
        >
          <select
            id={id}
            aria-invalid={error !== undefined || undefined}
            aria-describedby={describedBy}
            className="text-body text-ink h-full w-full min-w-0 cursor-pointer appearance-none bg-transparent pr-7 outline-none"
            {...rest}
          >
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDown
            className="text-ink-muted pointer-events-none absolute right-3.5 size-4"
            aria-hidden="true"
          />
        </div>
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
}

export interface TextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  label: string;
  hint?: string;
}

export function Textarea({ label, hint, className, ...rest }: TextareaProps) {
  const id = useId();
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-small text-ink font-medium">
        {label}
      </label>
      <textarea
        id={id}
        aria-describedby={hint !== undefined ? `${id}-hint` : undefined}
        className="rounded-control border-line-strong bg-surface text-body focus:border-accent focus:ring-accent-soft placeholder:text-ink-subtle border px-3.5 py-2.5 outline-none focus:ring-2"
        {...rest}
      />
      {hint !== undefined && (
        <p id={`${id}-hint`} className="text-small text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
