/**
 * /bill/:token — one member's bill for one month, for anyone holding the link (no sign-in).
 *
 * The token is unguessable, expires after 60 days and stops working when the group is deleted.
 * The database returns only this bill: no other members, no group details beyond its name.
 */
import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { LogIn } from 'lucide-react';
import { buttonClasses } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { CoinMark } from '@/components/ui/CoinMark';
import { fetchPublicBill } from '@/features/groups/api';
import { BillWorkspace } from './BillWorkspace';
import { SiteCredit } from '@/components/layout/SiteCredit';

const expiryFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

export function PublicBillPage() {
  const { token = '' } = useParams();
  const bill = useQuery({
    queryKey: ['public-bill', token],
    queryFn: () => fetchPublicBill(token),
    retry: 1,
  });

  return (
    <div className="bg-canvas text-ink min-h-dvh">
      <header className="mx-auto flex max-w-xl items-center justify-between gap-3 px-4 py-4">
        <Link to="/" className="font-display group flex items-center gap-2.5 font-semibold">
          <CoinMark spin className="size-8" />
          FairSplit
        </Link>
        <ThemeToggle />
      </header>
      <main className="mx-auto max-w-xl px-4 pb-16">
        {bill.isPending ? (
          <Skeleton className="rounded-card h-[36rem]" />
        ) : bill.isError ? (
          <Card padding="lg">
            <div role="alert">
              <h1 className="text-h3 font-semibold">Couldn&apos;t load this bill</h1>
              <p className="text-ink-muted mt-2">Check your connection and reload the page.</p>
            </div>
          </Card>
        ) : bill.data === null ? (
          <Card padding="lg">
            <h1 className="text-h3 font-semibold">This bill link doesn&apos;t work</h1>
            <p className="text-ink-muted mt-2">
              It may have expired or been mistyped. Ask your group&apos;s moderator for a new one, or sign in
              to see your bills.
            </p>
          </Card>
        ) : (
          <>
            <h1 className="sr-only">FairSplit bill</h1>
            <BillWorkspace
              bill={bill.data}
              pay="live"
              getLink={() => Promise.resolve(window.location.href)}
              linkNote="Share image and Copy text include this page's link."
            />
            {bill.data.expiresAt && (
              <p className="text-caption text-ink-muted mt-4 text-center">
                This link works until {expiryFormat.format(new Date(bill.data.expiresAt))}.
              </p>
            )}
          </>
        )}
        <div className="mt-6 flex flex-col items-center gap-2 text-center">
          <p className="text-small text-ink-muted">Want every expense and the full history?</p>
          <Link to="/?signin=member" className={buttonClasses({ variant: 'secondary' })}>
            <LogIn className="size-4" aria-hidden="true" />
            Sign in for details
          </Link>
        </div>
        <SiteCredit />
      </main>
    </div>
  );
}
