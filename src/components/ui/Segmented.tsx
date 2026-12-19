import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

export interface SegmentedProps<T extends string> {
  /** Accessible group name (visually hidden). */
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string | undefined;
}

/** Built on native radio inputs, so arrow keys, form semantics and screen readers work out of the box. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: SegmentedProps<T>) {
  const name = useId();
  return (
    <fieldset className={cn('bg-surface-sunken inline-flex rounded-full p-1', className)}>
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label key={option.value} className="relative flex-1">
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onChange={() => {
              onChange(option.value);
            }}
            className="peer sr-only"
          />
          <span
            className={cn(
              'text-small flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 font-medium whitespace-nowrap',
              'text-ink-muted transition-colors duration-150 [&_svg]:size-4',
              'peer-checked:bg-surface peer-checked:text-ink peer-checked:shadow-[0_1px_2px_rgb(6_16_15/0.12)]',
              'peer-focus-visible:outline-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2',
            )}
          >
            {option.icon}
            {option.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
