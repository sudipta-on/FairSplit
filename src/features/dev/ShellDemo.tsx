import { useState } from 'react';
import { Link, Route, Routes } from 'react-router';
import { ArrowLeftRight, House, Plus, ReceiptText, RefreshCw, UserRound } from 'lucide-react';
import { AppShell, type NavItem } from '@/components/layout/AppShell';
import { PageBody, PageHeader } from '@/components/layout/PageHeader';
import { ThemeSwitcher } from '@/components/layout/ThemeSwitcher';
import { Amount, BalanceFigure } from '@/components/ui/Amount';
import { Avatar } from '@/components/ui/Avatar';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';

const nav: readonly NavItem[] = [
  { to: '/dev/shell', label: 'Home', icon: House, end: true },
  { to: '/dev/shell/expenses', label: 'Expenses', icon: ReceiptText },
  { to: '/dev/shell/settle', label: 'Settle', icon: ArrowLeftRight },
  { to: '/dev/shell/profile', label: 'Profile', icon: UserRound },
];

/** Development-only preview of the app frame with sample content. */
export function ShellDemo() {
  const [addOpen, setAddOpen] = useState(false);
  return (
    <AppShell
      title="Flat 4B"
      subtitle="Sample group"
      nav={nav}
      primaryAction={{
        label: 'Add expense',
        icon: Plus,
        onClick: () => {
          setAddOpen(true);
        },
      }}
      railFooter={<ThemeSwitcher compact className="w-full" />}
    >
      <Routes>
        <Route index element={<DemoHome />} />
        <Route path="expenses" element={<DemoExpenses />} />
        <Route path="settle" element={<DemoSettle />} />
        <Route path="profile" element={<DemoProfile />} />
      </Routes>
      <Sheet
        open={addOpen}
        onOpenChange={setAddOpen}
        title="Add expense"
        footer={
          <Button
            fullWidth
            size="lg"
            onClick={() => {
              setAddOpen(false);
              toast('Sample only — nothing was saved', 'info');
            }}
          >
            Close sample
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <Input label="Title" placeholder="e.g. Groceries" />
          <Input label="Amount" leading="₹" inputMode="decimal" placeholder="0.00" />
          <p className="text-small text-ink-muted">The real expense form arrives in milestone M4.</p>
        </div>
      </Sheet>
    </AppShell>
  );
}

const recent = [
  { title: 'Groceries — BigBasket', by: 'Priya', share: -60000n },
  { title: 'Wi-Fi, October', by: 'You', share: 89850n },
  { title: 'Cooking gas refill', by: 'Arjun', share: -27500n },
] as const;

function DemoHome() {
  return (
    <>
      <PageHeader title="Good evening, Rahul" description="October 2026" />
      <PageBody>
        <Card padding="lg">
          <BalanceFigure paise={-86033n} />
          <div className="mt-5 flex gap-2">
            <Link to="/dev/shell/settle" className={buttonClasses({ size: 'md' })}>
              Settle up
            </Link>
            <Link to="/dev/shell/expenses" className={buttonClasses({ variant: 'secondary' })}>
              See breakdown
            </Link>
          </div>
        </Card>
        <h2 className="font-display text-title mt-2 font-semibold">Recent</h2>
        <Card padding="none">
          <ul className="divide-line divide-y">
            {recent.map((item) => (
              <li key={item.title} className="flex items-center gap-3 px-4 py-3.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{item.title}</p>
                  <p className="text-small text-ink-muted">Paid by {item.by}</p>
                </div>
                <Amount paise={item.share} toned signed />
              </li>
            ))}
          </ul>
        </Card>
      </PageBody>
    </>
  );
}

function DemoExpenses() {
  const [loading, setLoading] = useState(true);
  return (
    <>
      <PageHeader
        title="Expenses"
        actions={
          <IconButton
            label={loading ? 'Show loaded state' : 'Show loading state'}
            icon={<RefreshCw />}
            onClick={() => {
              setLoading((value) => !value);
            }}
          />
        }
      />
      <PageBody>
        {loading ? (
          <Card padding="none" aria-busy="true">
            <span role="status" className="sr-only">
              Loading expenses
            </span>
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="border-line flex items-center gap-3 border-b px-4 py-4 last:border-0">
                <Skeleton className="size-10 rounded-full" />
                <div className="flex-1">
                  <Skeleton className="h-3.5 w-1/2" />
                  <Skeleton className="mt-2 h-3 w-1/3" />
                </div>
                <Skeleton className="h-4 w-16" />
              </div>
            ))}
          </Card>
        ) : (
          <Card padding="none">
            <ul className="divide-line divide-y">
              {recent.map((item) => (
                <li key={item.title} className="flex items-center gap-3 px-4 py-3.5">
                  <Avatar name={item.by} />
                  <p className="min-w-0 flex-1 truncate font-medium">{item.title}</p>
                  <Amount paise={item.share} toned signed />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </PageBody>
    </>
  );
}

function DemoSettle() {
  return (
    <>
      <PageHeader title="Settle" />
      <PageBody>
        <Card padding="none">
          <EmptyState
            icon={<ArrowLeftRight />}
            title="Nothing to settle yet"
            description="When this month's expenses are in, you'll see who to pay and how much."
          />
        </Card>
      </PageBody>
    </>
  );
}

function DemoProfile() {
  return (
    <>
      <PageHeader title="Profile" />
      <PageBody>
        <Card padding="lg" className="flex items-center gap-4">
          <Avatar name="Rahul Das" size="lg" />
          <div>
            <p className="font-display text-title font-semibold">Rahul Das</p>
            <p className="text-small text-ink-muted">Member · RAHUL-04</p>
          </div>
        </Card>
        <Card padding="lg">
          <p className="mb-3 font-medium">Appearance</p>
          <ThemeSwitcher />
        </Card>
      </PageBody>
    </>
  );
}
