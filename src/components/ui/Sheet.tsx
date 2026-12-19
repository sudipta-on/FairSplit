import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useDragControls, useReducedMotion, type PanInfo } from 'motion/react';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { DESKTOP_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { IconButton } from './IconButton';

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  /** Sticky action area (e.g. the primary button). Stays in the thumb zone on phones. */
  footer?: ReactNode;
}

const DISMISS_DISTANCE = 120;
const DISMISS_VELOCITY = 600;

/**
 * Bottom sheet on phones, centred dialog on larger screens.
 * Built on the native <dialog> element: focus is trapped, the page behind is inert, Escape closes.
 * On phones it can be dragged down from its handle to dismiss.
 */
export function Sheet({ open, onOpenChange, title, description, children, footer }: SheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [mounted, setMounted] = useState(open);
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const reduceMotion = useReducedMotion() ?? false;
  const dragControls = useDragControls();
  const titleId = useId();
  const descriptionId = useId();

  // Mount as soon as it opens; unmount only after the exit animation finishes.
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && dialog && !dialog.open) dialog.showModal();
  }, [open, mounted]);

  const requestClose = () => {
    onOpenChange(false);
  };

  const handleDragEnd = (_event: PointerEvent | MouseEvent | TouchEvent, info: PanInfo) => {
    if (info.offset.y > DISMISS_DISTANCE || info.velocity.y > DISMISS_VELOCITY) requestClose();
  };

  if (!mounted) return null;

  const hidden = reduceMotion
    ? { opacity: 0 }
    : isDesktop
      ? { opacity: 0, scale: 0.97, y: 8 }
      : { y: '100%' };

  // Backdrop click is a pointer convenience; keyboard users close with Escape or the Close button.
  /* eslint-disable jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */
  return (
    <dialog
      ref={dialogRef}
      className="sheet-dialog m-0 h-full max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 backdrop:bg-transparent"
      aria-labelledby={titleId}
      aria-describedby={description !== undefined ? descriptionId : undefined}
      onCancel={(event) => {
        // Escape key: run our animated close instead of the instant native one.
        event.preventDefault();
        requestClose();
      }}

      onClick={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div className="pointer-events-none flex h-full w-full items-end justify-center md:items-center md:p-6">
        <AnimatePresence
          onExitComplete={() => {
            dialogRef.current?.close();
            setMounted(false);
          }}
        >
          {open && (
            <motion.div
              key="sheet"
              initial={hidden}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={hidden}
              transition={{ type: 'tween', ease: [0.22, 1, 0.36, 1], duration: reduceMotion ? 0.12 : 0.32 }}
              drag={isDesktop || reduceMotion ? false : 'y'}
              dragListener={false}
              dragControls={dragControls}
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.7 }}
              onDragEnd={handleDragEnd}
              className={cn(
                'bg-surface text-ink shadow-float pointer-events-auto flex max-h-[92dvh] w-full flex-col',
                'rounded-t-sheet md:rounded-sheet md:max-h-[85dvh] md:max-w-lg',
              )}
            >
              <div
                className="shrink-0 touch-none px-5 pt-2.5 md:pt-5"
                onPointerDown={(event) => {
                  if (!isDesktop) dragControls.start(event);
                }}
              >
                <div
                  className="bg-line-strong mx-auto mb-3 h-1.5 w-10 rounded-full md:hidden"
                  aria-hidden="true"
                />
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1 pt-1.5">
                    <h2 id={titleId} className="font-display text-title font-semibold">
                      {title}
                    </h2>
                    {description !== undefined && (
                      <p id={descriptionId} className="text-small text-ink-muted mt-1">
                        {description}
                      </p>
                    )}
                  </div>
                  <IconButton
                    label="Close"
                    icon={<X />}
                    tone="filled"
                    onClick={requestClose}
                    className="-mr-1.5"
                  />
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-4 pb-5">
                {children}
              </div>
              {footer !== undefined && (
                <div className="border-line shrink-0 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                  {footer}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </dialog>
  );
  /* eslint-enable jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */
}
