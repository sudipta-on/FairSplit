import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { brand } from '@/app/brand';
import { publicPages } from '@/app/publicPages';
import { LegalLayout } from './LegalLayout';

export function SitemapPage() {
  return (
    <LegalLayout
      title="Sitemap"
      intro={`Every public page on ${brand.name}. Group dashboards open after you sign in.`}
    >
      <ul className="border-line divide-line rounded-card divide-y border">
        {publicPages.map((page) => (
          <li key={page.path}>
            <Link
              to={page.path}
              className="hover:bg-surface-sunken group flex items-center gap-4 px-5 py-4 transition-colors"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{page.title}</span>
                <span className="text-small text-ink-muted block">{page.description}</span>
              </span>
              <span className="text-caption text-ink-muted tabular hidden sm:block">{page.path}</span>
              <ChevronRight
                className="text-ink-subtle size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
          </li>
        ))}
      </ul>
    </LegalLayout>
  );
}
