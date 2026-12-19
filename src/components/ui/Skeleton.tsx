import { cn } from '@/lib/cn';

/** Placeholder block for loading content. Purely decorative: pair with an aria-busy container. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-control bg-surface-sunken',
        'bg-[linear-gradient(90deg,transparent_25%,color-mix(in_oklab,var(--line)_70%,transparent)_50%,transparent_75%)]',
        'bg-[length:200%_100%] motion-safe:animate-[shimmer_1.6s_ease-in-out_infinite]',
        className,
      )}
    />
  );
}
