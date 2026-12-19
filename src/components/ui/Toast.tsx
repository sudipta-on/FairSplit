import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { create } from 'zustand';
import { cn } from '@/lib/cn';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

interface ToastItem {
  id: number;
  title: string;
  description: string | undefined;
  tone: ToastTone;
  duration: number;
}

interface ToastState {
  items: ToastItem[];
  push: (item: Omit<ToastItem, 'id'>) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;

export const useToastStore = create<ToastState>()((set, get) => ({
  items: [],
  push: (item) => {
    const id = nextId++;
    set({ items: [...get().items.slice(-3), { ...item, id }] });
    window.setTimeout(() => {
      get().dismiss(id);
    }, item.duration);
  },
  dismiss: (id) => {
    set({ items: get().items.filter((entry) => entry.id !== id) });
  },
}));

/**
 * Floating alert in the corner. Use the same verb as the action: "Group created" after "Create group".
 * Errors stay longer and are announced assertively.
 */
export function toast(title: string, tone: ToastTone = 'success', description?: string): void {
  useToastStore.getState().push({
    title,
    tone,
    description,
    duration: tone === 'error' ? 7000 : tone === 'warning' ? 6000 : 4000,
  });
}

const icons = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleAlert } as const;
const toneStyles = {
  info: { icon: 'text-accent', bar: 'bg-accent' },
  success: { icon: 'text-receive', bar: 'bg-receive' },
  warning: { icon: 'text-pending', bar: 'bg-pending-fill' },
  error: { icon: 'text-owe', bar: 'bg-owe' },
} as const;

function subscribeDialogs(callback: () => void) {
  const observer = new MutationObserver(callback);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['open'],
  });
  return () => {
    observer.disconnect();
  };
}

/** The open modal dialog, if any (the last one opened is on top). */
function topDialog(): HTMLDialogElement | null {
  const open = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
  return open.length > 0 ? (open[open.length - 1] ?? null) : null;
}

/**
 * Corner notifications. A modal <dialog> sits in the browser's top layer and makes the rest of the
 * page inert, so while one is open the toasts render inside it: still on top, still dismissible.
 */
export function Toaster() {
  const host = useSyncExternalStore(subscribeDialogs, topDialog, () => null);
  const items = useToastStore((state) => state.items);
  const dismiss = useToastStore((state) => state.dismiss);
  const reduceMotion = useReducedMotion() ?? false;
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      aria-label="Notifications"
      className="pt-safe pointer-events-none fixed inset-x-0 top-0 z-[60] flex flex-col items-center gap-2 px-3 pt-3 sm:right-4 sm:left-auto sm:items-end sm:pt-4"
    >
      <AnimatePresence initial={false}>
        {items.map((item) => {
          const Icon = icons[item.tone];
          const tone = toneStyles[item.tone];
          return (
            <motion.div
              key={item.id}
              layout
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 24, scale: 0.98 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 24 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="bg-surface border-line text-ink shadow-float pointer-events-auto relative w-full max-w-sm overflow-hidden rounded-[1rem] border"
            >
              <div className="flex items-start gap-3 py-3 pr-2 pl-3.5">
                <Icon className={cn('mt-0.5 size-5 shrink-0', tone.icon)} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-small font-semibold">{item.title}</p>
                  {item.description !== undefined && (
                    <p className="text-small text-ink-muted mt-0.5">{item.description}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    dismiss(item.id);
                  }}
                  className="text-ink-muted hover:bg-surface-sunken hover:text-ink -my-1 rounded-full p-1.5"
                  aria-label="Dismiss notification"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
              {!reduceMotion && (
                <motion.span
                  aria-hidden="true"
                  className={cn('absolute bottom-0 left-0 h-0.5 origin-left opacity-70', tone.bar)}
                  style={{ width: '100%' }}
                  initial={{ scaleX: 1 }}
                  animate={{ scaleX: 0 }}
                  transition={{ duration: item.duration / 1000, ease: 'linear' }}
                />
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>,
    host ?? document.body,
  );
}
