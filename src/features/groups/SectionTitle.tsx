import type { ReactNode } from 'react';

/** A dashboard section's name: an icon, the name and a one-line note, with room for controls. */
export function SectionTitle({
  icon,
  title,
  note,
  id,
  aside,
}: {
  icon: ReactNode;
  title: string;
  note?: ReactNode;
  id?: string;
  aside?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        <span
          aria-hidden="true"
          className="bg-accent-soft text-accent grid size-9 shrink-0 place-items-center rounded-xl [&_svg]:size-[1.1rem]"
        >
          {icon}
        </span>
        <div className="min-w-0">
          <h2 id={id} className="font-display leading-tight font-semibold">
            {title}
          </h2>
          {note !== undefined && <p className="text-small text-ink-muted mt-0.5">{note}</p>}
        </div>
      </div>
      {aside}
    </div>
  );
}
