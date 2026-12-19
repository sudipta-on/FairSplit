import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { brand } from '@/app/brand';
import { SiteCredit } from '@/components/layout/SiteCredit';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { CoinMark } from '@/components/ui/CoinMark';
import { cn } from '@/lib/cn';

const legalLinks = [
  { to: '/privacy', label: 'Privacy policy' },
  { to: '/terms', label: 'Terms and conditions' },
  { to: '/sitemap', label: 'Sitemap' },
] as const;

/** The plain reading layout shared by the privacy policy, the terms and the sitemap. */
export function LegalLayout({
  title,
  intro,
  updated,
  children,
}: {
  title: string;
  intro: string;
  /** "Last updated" date, written out (e.g. 19 December 2026). */
  updated?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} · ${brand.name}`;
    window.scrollTo(0, 0);
    return () => {
      document.title = previous;
    };
  }, [title]);

  return (
    <div className="bg-canvas text-ink min-h-svh">
      <header className="border-line/70 border-b">
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-3 px-5 sm:px-8">
          <Link
            to="/"
            className="font-display text-title group mr-auto flex items-center gap-2.5 font-semibold tracking-[-0.02em]"
          >
            <CoinMark spin />
            {brand.name}
          </Link>
          <Link
            to="/"
            className="text-small text-ink-muted hover:text-ink inline-flex items-center gap-1.5 font-medium"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back to home
          </Link>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-5xl px-5 py-12 sm:px-8 sm:py-16">
        <div className="max-w-[68ch]">
          <h1 className="font-display text-[2.25rem] leading-[1.05] font-semibold tracking-[-0.03em] sm:text-[2.75rem]">
            {title}
          </h1>
          <p className="text-lead text-ink-muted mt-4">{intro}</p>
          {updated !== undefined && <p className="text-small text-ink-muted mt-3">Last updated {updated}</p>}
          <div className="mt-10 flex flex-col gap-10">{children}</div>
        </div>
      </main>

      <footer className="border-line/70 border-t">
        <div className="mx-auto flex max-w-5xl flex-col gap-5 px-5 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <nav aria-label="Legal" className="text-small flex flex-wrap gap-x-5 gap-y-2">
            {legalLinks.map((link) => (
              <Link key={link.to} to={link.to} className="text-ink-muted hover:text-ink transition-colors">
                {link.label}
              </Link>
            ))}
          </nav>
          <ThemeToggle showLabels="desktop" className="lg:max-w-[15rem]" />
        </div>
        <SiteCredit className="border-line/70 border-t" />
      </footer>
    </div>
  );
}

/** One numbered part of a legal page. */
export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-[1.3rem] leading-tight font-semibold tracking-[-0.01em]">{title}</h2>
      <div
        className={cn(
          'text-body text-ink-muted flex flex-col gap-3 leading-relaxed',
          '[&_strong]:text-ink [&_strong]:font-semibold [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-1.5 [&_ul]:pl-5',
          '[&_a]:text-accent [&_a]:underline [&_a]:underline-offset-2',
        )}
      >
        {children}
      </div>
    </section>
  );
}
