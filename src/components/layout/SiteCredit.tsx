import { creator } from '@/app/creator';
import { cn } from '@/lib/cn';

function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={className} fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.5 7.5 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8" />
    </svg>
  );
}

/** "Created by …" at the foot of every page, linking to the creator's GitHub profile when set. */
export function SiteCredit({ className, inline = false }: { className?: string; inline?: boolean }) {
  return (
    <p
      className={cn(
        'text-caption text-ink-muted flex items-center gap-1.5',
        // Inline: sits in a row someone else lays out. Otherwise it's its own centred strip.
        !inline && 'justify-center px-4 py-6 text-center',
        className,
      )}
    >
      <span>Created by</span>
      {creator.github !== null ? (
        <a
          href="https://github.com/sudipta-on"
          target="_blank"
          rel="noopener noreferrer"
          className="text-ink hover:text-accent inline-flex items-center gap-1 font-medium transition-colors"
        >
          <GithubMark className="size-3.5" />
          @sudipta-on
          <span className="sr-only"> on GitHub (opens in a new tab)</span>
        </a>
      ) : (
        <span className="text-ink font-medium">{creator.name}</span>
      )}
    </p>
  );
}
