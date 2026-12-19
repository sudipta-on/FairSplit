import type { ReactNode } from 'react';

export interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  /** Say what will appear here and how to make it happen. */
  description: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <div className="bg-accent-soft text-accent mb-4 flex size-14 items-center justify-center rounded-full [&_svg]:size-6">
        {icon}
      </div>
      <h3 className="font-display text-title font-semibold">{title}</h3>
      <p className="text-small text-ink-muted mt-1.5 max-w-[34ch]">{description}</p>
      {action !== undefined && <div className="mt-5">{action}</div>}
    </div>
  );
}
