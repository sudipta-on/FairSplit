import type { ReactNode } from 'react';

export interface PageHeaderProps {
  title: string;
  description?: string;
  /** Leading control, e.g. a back button. */
  leading?: ReactNode;
  /** Trailing controls, e.g. icon buttons. Keep to two on phones. */
  actions?: ReactNode;
}

export function PageHeader({ title, description, leading, actions }: PageHeaderProps) {
  return (
    <header className="glass border-line pt-safe sticky top-0 z-30 border-b md:static md:border-0 md:bg-transparent md:backdrop-blur-none">
      <div className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-3 md:px-8 md:pt-8 md:pb-2">
        {leading}
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-title md:text-headline truncate font-semibold">{title}</h1>
          {description !== undefined && <p className="text-small text-ink-muted truncate">{description}</p>}
        </div>
        {actions !== undefined && <div className="flex items-center gap-1">{actions}</div>}
      </div>
    </header>
  );
}

/** Standard content column under a PageHeader. */
export function PageBody({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pt-4 md:px-8">{children}</div>;
}
