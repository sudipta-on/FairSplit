import type { CSSProperties } from 'react';
import { cn } from '@/lib/cn';
import { packUrl } from './stickerPack';

export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '?';
  const second = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : (words[0]?.[1] ?? '');
  return (first + second).toUpperCase();
}

/** Stable hue per name so a person keeps the same colour everywhere. */
export function hueOf(name: string): number {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return hash % 360;
}

const sizes = {
  xs: 'size-6 text-[10px]',
  sm: 'size-8 text-caption',
  md: 'size-10 text-small',
  lg: 'size-14 text-lead',
  xl: 'size-20 text-title',
} as const;

export interface AvatarProps {
  name: string;
  src?: string | undefined;
  /** An image from src/assets/avatars (pk-…); initials when unset or not in the folder. */
  avatarId?: string | null | undefined;
  size?: keyof typeof sizes;
  className?: string;
}

export function Avatar({ name, src, avatarId, size = 'md', className }: AvatarProps) {
  const style = { '--avatar-h': hueOf(name) } as CSSProperties;
  const pack = packUrl(avatarId);
  return (
    <span
      style={style}
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold select-none',
        'bg-[oklch(0.92_0.05_var(--avatar-h))] text-[oklch(0.36_0.09_var(--avatar-h))]',
        'dark:bg-[oklch(0.34_0.06_var(--avatar-h))] dark:text-[oklch(0.9_0.06_var(--avatar-h))]',
        sizes[size],
        className,
      )}
    >
      {pack !== undefined ? (
        <img src={pack} alt={name} className="size-full object-cover" loading="lazy" />
      ) : src !== undefined ? (
        <img src={src} alt={name} className="size-full object-cover" />
      ) : (
        <span role="img" aria-label={name}>
          {initialsOf(name)}
        </span>
      )}
    </span>
  );
}
