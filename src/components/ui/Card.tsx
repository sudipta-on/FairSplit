import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'md' | 'lg';
  /** Sunken cards sit inside other surfaces (e.g. a breakdown inside a sheet). */
  tone?: 'raised' | 'sunken';
}

const paddings = { none: '', md: 'p-4', lg: 'p-5 md:p-6' } as const;

export function Card({ padding = 'md', tone = 'raised', className, ...rest }: CardProps) {
  return (
    <div
      className={cn(
        'rounded-card',
        tone === 'raised' ? 'bg-surface border-line border' : 'bg-surface-sunken',
        paddings[padding],
        className,
      )}
      {...rest}
    />
  );
}
