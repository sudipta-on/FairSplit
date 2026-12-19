import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface ListboxOption {
  value: string;
  label: string;
}

/**
 * A styled dropdown for mouse and keyboard: a combobox button that opens a listbox with the chosen
 * item ticked. Arrow keys, Home / End, Enter or Space, Escape and typing a letter all work, as in
 * a native select. Phones keep the native picker (see Select).
 */
export function Listbox({
  value,
  options,
  onChange,
  disabled = false,
  invalid = false,
  labelledBy,
  ariaLabel,
  describedBy,
  id,
  buttonClassName,
  leading,
  align = 'start',
}: {
  value: string;
  options: readonly ListboxOption[];
  onChange: (value: string) => void;
  disabled?: boolean | undefined;
  invalid?: boolean;
  labelledBy?: string;
  ariaLabel?: string;
  describedBy?: string | undefined;
  id?: string;
  buttonClassName?: string;
  leading?: ReactNode;
  align?: 'start' | 'end';
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [above, setAbove] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const selected = options.find((o) => o.value === value);

  const show = () => {
    if (disabled) return;
    const rect = buttonRef.current?.getBoundingClientRect();
    // Open upward when there isn't room for the list below the button.
    setAbove(
      rect !== undefined &&
        window.innerHeight - rect.bottom < 280 &&
        rect.top > window.innerHeight - rect.bottom,
    );
    setActive(selectedIndex);
    setOpen(true);
  };
  const close = (focusButton = true) => {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  };
  const choose = (index: number) => {
    const option = options[index];
    if (option && option.value !== value) onChange(option.value);
    close();
  };

  // Close when clicking anywhere else.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  // Keep the highlighted option in view.
  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${String(active)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const last = options.length - 1;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        if (!open) {
          show();
          return;
        }
        setActive((i) => (event.key === 'ArrowDown' ? Math.min(last, i + 1) : Math.max(0, i - 1)));
        return;
      }
      case 'Home':
      case 'End':
        if (!open) return;
        event.preventDefault();
        setActive(event.key === 'Home' ? 0 : last);
        return;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (open) choose(active);
        else show();
        return;
      case 'Escape':
        if (open) {
          // Close only the list, not a sheet it sits in.
          event.preventDefault();
          event.stopPropagation();
          close();
        }
        return;
      case 'Tab':
        if (open) setOpen(false);
        return;
      default:
        if (event.key.length === 1 && /\S/.test(event.key)) {
          // Type-ahead: jump to the first option starting with what was typed.
          const now = Date.now();
          typed.current = {
            text: (now - typed.current.at < 700 ? typed.current.text : '') + event.key.toLowerCase(),
            at: now,
          };
          const hit = options.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text));
          if (hit >= 0) {
            if (open) setActive(hit);
            else if (options[hit]?.value !== value) onChange(options[hit]?.value ?? value);
          }
        }
    }
  };

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        ref={buttonRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${String(active)}` : undefined}
        aria-labelledby={labelledBy}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        onClick={() => {
          if (open) close(false);
          else show();
        }}
        onKeyDown={onKeyDown}
        className={cn(
          'group flex w-full min-w-0 items-center gap-2 text-left outline-none disabled:cursor-not-allowed disabled:opacity-55',
          buttonClassName,
        )}
      >
        {leading}
        <span className="min-w-0 flex-1 truncate">{selected?.label ?? 'Choose'}</span>
        <ChevronDown
          className={cn(
            'text-ink-muted size-4 shrink-0 transition-transform duration-200',
            open && 'text-accent rotate-180',
          )}
          aria-hidden="true"
        />
      </button>
      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-labelledby={labelledBy}
          aria-label={ariaLabel}
          tabIndex={-1}
          className={cn(
            'listbox-pop border-line bg-surface/95 rounded-control absolute z-50 max-h-72 min-w-full overflow-auto border p-1.5 shadow-[0_18px_40px_-12px_rgb(0_0_0/0.35),0_2px_6px_rgb(0_0_0/0.08)] backdrop-blur-md',
            above ? 'bottom-full mb-2 origin-bottom' : 'top-full mt-2 origin-top',
            align === 'end' ? 'right-0' : 'left-0',
          )}
        >
          {options.map((option, index) => {
            const isSelected = option.value === value;
            const isActive = index === active;
            return (
              // Keys go to the combobox button (aria-activedescendant), so options need only the click.
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events
              <li
                key={option.value}
                id={`${listId}-${String(index)}`}
                data-index={index}
                role="option"
                aria-selected={isSelected}
                onPointerMove={() => {
                  setActive(index);
                }}
                onClick={() => {
                  choose(index);
                }}
                className={cn(
                  'text-small relative flex cursor-pointer items-center gap-2.5 rounded-[calc(var(--radius-control)-0.35rem)] py-2 pr-3 pl-3 whitespace-nowrap transition-colors duration-100',
                  isActive ? 'bg-accent-soft text-ink' : 'text-ink',
                  isSelected && 'font-semibold',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'bg-accent absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-full transition-opacity',
                    isActive ? 'opacity-100' : 'opacity-0',
                  )}
                />
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                <Check
                  className={cn('text-accent size-4 shrink-0', isSelected ? 'opacity-100' : 'opacity-0')}
                  aria-hidden="true"
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
