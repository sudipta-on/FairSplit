import { useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';
import { Sheet } from '@/components/ui/Sheet';
import { cn } from '@/lib/cn';
import { currentMonth, monthLabel, shiftMonth } from './api';
import { latestMonth } from './scope';

const SHORT_MONTHS = Array.from({ length: 12 }, (_, index) =>
  new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2026, index, 1)),
  ),
);

/** Previous / next month arrows around a button that opens a year-and-month grid. */
export function MonthPicker({
  month,
  onChange,
  /** Months that have expenses or were closed; marked with a dot in the grid. */
  activeMonths,
}: {
  month: string;
  onChange: (month: string) => void;
  activeMonths?: ReadonlySet<string>;
}) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(() => Number(month.slice(0, 4)));
  const latest = latestMonth();
  const now = currentMonth();

  return (
    <div className="bg-surface border-line inline-flex items-center rounded-full border p-1">
      <IconButton
        label="Previous month"
        icon={<ChevronLeft />}
        className="size-9"
        onClick={() => {
          onChange(shiftMonth(month, -1));
        }}
      />
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          setYear(Number(month.slice(0, 4)));
          setOpen(true);
        }}
        className="text-small hover:bg-surface-sunken flex h-9 min-w-36 items-center justify-center gap-2 rounded-full px-3 font-semibold"
      >
        <CalendarDays className="text-ink-muted size-4" aria-hidden="true" />
        {monthLabel(month)}
      </button>
      <IconButton
        label="Next month"
        icon={<ChevronRight />}
        className="size-9"
        disabled={month >= latest}
        onClick={() => {
          onChange(shiftMonth(month, 1));
        }}
      />

      <Sheet open={open} onOpenChange={setOpen} title="Choose a month">
        <div className="flex items-center justify-between pb-4">
          <IconButton
            label="Previous year"
            icon={<ChevronLeft />}
            tone="filled"
            onClick={() => {
              setYear((y) => y - 1);
            }}
          />
          <p className="font-display text-title font-semibold tabular-nums" aria-live="polite">
            {year}
          </p>
          <IconButton
            label="Next year"
            icon={<ChevronRight />}
            tone="filled"
            disabled={year >= Number(latest.slice(0, 4))}
            onClick={() => {
              setYear((y) => y + 1);
            }}
          />
        </div>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {SHORT_MONTHS.map((name, index) => {
            const value = `${String(year)}-${String(index + 1).padStart(2, '0')}-01`;
            const selected = value === month;
            const disabled = value > latest;
            return (
              <button
                key={value}
                type="button"
                disabled={disabled}
                aria-pressed={selected}
                aria-label={monthLabel(value)}
                onClick={() => {
                  onChange(value);
                  setOpen(false);
                }}
                className={cn(
                  'rounded-control text-small relative flex h-14 flex-col items-center justify-center gap-0.5 border font-medium transition-colors',
                  selected
                    ? 'bg-accent text-on-accent border-transparent'
                    : 'border-line hover:border-line-strong hover:bg-surface-sunken',
                  disabled && 'pointer-events-none opacity-40',
                )}
              >
                {name}
                <span className="flex h-1.5 items-center gap-1" aria-hidden="true">
                  {activeMonths?.has(value) && (
                    <span className={cn('size-1.5 rounded-full', selected ? 'bg-on-accent' : 'bg-accent')} />
                  )}
                  {value === now && !selected && (
                    <span className="text-accent text-[10px] leading-none">now</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        {activeMonths !== undefined && (
          <p className="text-caption text-ink-muted mt-4 flex items-center gap-1.5">
            <span className="bg-accent size-1.5 rounded-full" aria-hidden="true" /> Has expenses
          </p>
        )}
      </Sheet>
    </div>
  );
}
