import { clsx, type ClassValue } from 'clsx';

/** Join class names. Variants are designed not to collide, so no merge step is needed. */
export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}
