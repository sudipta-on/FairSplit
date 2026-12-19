import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface IconButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'aria-label' | 'children'
> {
  /** Required: icon-only controls must have an accessible name. */
  label: string;
  icon: ReactNode;
  tone?: 'plain' | 'filled';
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, tone = 'plain', className, type, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-11 shrink-0 items-center justify-center rounded-full transition-colors duration-150',
        'disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-5',
        tone === 'plain'
          ? 'text-ink-muted hover:bg-surface-sunken hover:text-ink'
          : 'bg-surface-sunken text-ink hover:bg-line',
        className,
      )}
      {...rest}
    >
      {icon}
    </button>
  );
});
