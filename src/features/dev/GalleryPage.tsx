import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Plus, ReceiptText, Wallet } from 'lucide-react';
import { ThemeSwitcher } from '@/components/layout/ThemeSwitcher';
import { Amount, BalanceFigure } from '@/components/ui/Amount';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { PinInput } from '@/components/ui/PinInput';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';

/** Development-only reference for every design-system primitive, in both themes. Sample data only. */
export function GalleryPage() {
  return (
    <div className="pt-safe mx-auto max-w-3xl px-4 pb-24 md:px-8">
      <header className="flex flex-wrap items-center gap-3 py-6">
        <Link to="/" className={buttonClasses({ variant: 'ghost', size: 'sm' })}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          Home
        </Link>
        <h1 className="font-display text-headline flex-1 font-semibold">Component gallery</h1>
        <ThemeSwitcher />
      </header>
      <div className="flex flex-col gap-10">
        <ColourSection />
        <TypeSection />
        <BalanceSection />
        <ButtonSection />
        <FormSection />
        <DisplaySection />
        <FeedbackSection />
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`section-${title}`}>
      <h2 id={`section-${title}`} className="font-display text-title mb-4 font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

const swatches = [
  ['canvas', 'bg-canvas'],
  ['surface', 'bg-surface'],
  ['sunken', 'bg-surface-sunken'],
  ['ink', 'bg-ink'],
  ['muted ink', 'bg-ink-muted'],
  ['line', 'bg-line-strong'],
  ['peacock', 'bg-accent'],
  ['peacock soft', 'bg-accent-soft'],
  ['owe · chili', 'bg-owe'],
  ['receive · leaf', 'bg-receive'],
  ['pending · marigold', 'bg-pending-fill'],
] as const;

function ColourSection() {
  return (
    <Section title="Colour">
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        {swatches.map(([name, className]) => (
          <div key={name}>
            <div className={`rounded-control border-line h-14 border ${className}`} />
            <p className="text-caption text-ink-muted mt-1.5">{name}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}

function TypeSection() {
  return (
    <Section title="Type">
      <Card padding="lg" className="flex flex-col gap-3">
        <p className="font-display text-display font-semibold tracking-[-0.03em]">Rent is in</p>
        <p className="font-display text-headline font-semibold">October settlement</p>
        <p className="font-display text-title font-semibold">Electricity bill</p>
        <p className="text-lead">Split equally between four flatmates.</p>
        <p className="text-body text-ink-muted">
          Body text stays under 80 characters a line so long explanations remain easy to read on any screen.
        </p>
        <p className="text-small text-ink-muted">Added by Priya · 12 Oct</p>
        <div className="tabular text-body flex flex-col items-end">
          <span>₹1,11,111.11</span>
          <span>₹8,888.88</span>
          <span>₹250.00</span>
        </div>
      </Card>
    </Section>
  );
}

function BalanceSection() {
  return (
    <Section title="Balance figure">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card padding="lg">
          <BalanceFigure paise={124550n} />
        </Card>
        <Card padding="lg">
          <BalanceFigure paise={-86033n} />
        </Card>
        <Card padding="lg">
          <BalanceFigure paise={0n} />
        </Card>
      </div>
    </Section>
  );
}

function ButtonSection() {
  const [saving, setSaving] = useState(false);
  const save = () => {
    setSaving(true);
    window.setTimeout(() => {
      setSaving(false);
      toast('Changes saved');
    }, 1200);
  };
  return (
    <Section title="Buttons">
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={save} loading={saving}>
          Save changes
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            toast('UPI ID copied', 'info');
          }}
        >
          Copy UPI ID
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            toast('Filters cleared', 'info');
          }}
        >
          Clear filters
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            toast('This is how errors look', 'error');
          }}
        >
          Delete expense
        </Button>
        <Button disabled>Disabled</Button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          onClick={() => {
            toast('Small button pressed', 'info');
          }}
        >
          Small
        </Button>
        <Button
          size="lg"
          leadingIcon={<Wallet className="size-5" aria-hidden="true" />}
          onClick={() => {
            toast('Large button pressed', 'info');
          }}
        >
          Pay ₹860.33
        </Button>
        <IconButton
          label="Add expense"
          icon={<Plus />}
          tone="filled"
          onClick={() => {
            toast('Icon button pressed', 'info');
          }}
        />
      </div>
    </Section>
  );
}

function FormSection() {
  const [amount, setAmount] = useState('');
  const [pin, setPin] = useState('');
  const [split, setSplit] = useState<'equal' | 'ratio' | 'fixed'>('equal');
  const amountError =
    amount !== '' && !/^\d+(\.\d{1,2})?$/.test(amount) ? 'Enter an amount like 250 or 249.50' : undefined;
  return (
    <Section title="Form controls">
      <Card padding="lg" className="flex flex-col gap-5">
        <Input label="Title" placeholder="e.g. Groceries" />
        <Input
          label="Amount"
          leading="₹"
          inputMode="decimal"
          placeholder="0.00"
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value);
          }}
          error={amountError}
          hint="Up to two decimal places."
        />
        <PinInput label="PIN" value={pin} onChange={setPin} />
        <Segmented
          label="Split method"
          value={split}
          onChange={setSplit}
          options={[
            { value: 'equal', label: 'Equal' },
            { value: 'ratio', label: 'Ratio' },
            { value: 'fixed', label: 'Fixed' },
          ]}
        />
      </Card>
    </Section>
  );
}

const sampleLines = [
  { name: 'Priya Sharma', note: 'Paid ₹2,400.00', paise: 180000n },
  { name: 'Arjun Mehta', note: 'Share ₹600.00', paise: -60000n },
  { name: 'Kavya Nair', note: 'Share ₹600.00', paise: -60000n },
  { name: 'Rahul Das', note: 'Share ₹600.00', paise: -60000n },
] as const;

function DisplaySection() {
  return (
    <Section title="Cards, badges, avatars">
      <Card padding="none">
        <div className="flex items-center justify-between gap-3 p-4">
          <div>
            <p className="font-medium">Groceries — BigBasket</p>
            <p className="text-small text-ink-muted">12 Oct · split equally</p>
          </div>
          <Amount paise={240000n} className="text-lead" />
        </div>
        <ul className="border-line border-t">
          {sampleLines.map((line) => (
            <li key={line.name} className="flex items-center gap-3 px-4 py-3">
              <Avatar name={line.name} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-small truncate font-medium">{line.name}</p>
                <p className="text-caption text-ink-muted">{line.note}</p>
              </div>
              <Amount paise={line.paise} toned signed />
            </li>
          ))}
        </ul>
      </Card>
      <div className="mt-4 flex flex-wrap gap-2">
        <Badge>Draft</Badge>
        <Badge tone="accent">Moderator</Badge>
        <Badge tone="pending">Awaiting confirmation</Badge>
        <Badge tone="receive">Confirmed</Badge>
        <Badge tone="owe">Overdue</Badge>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Avatar name="Priya Sharma" size="lg" />
        <Avatar name="Arjun Mehta" />
        <Avatar name="kavya" size="sm" />
      </div>
    </Section>
  );
}

function FeedbackSection() {
  const [sheetOpen, setSheetOpen] = useState(false);
  return (
    <Section title="Loading, empty, sheet, toast">
      <div className="grid gap-3 sm:grid-cols-2">
        <Card padding="lg" aria-busy="true">
          <span role="status" className="sr-only">
            Loading expenses
          </span>
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="mt-3 h-10 w-2/3" />
          <Skeleton className="mt-5 h-3 w-full" />
          <Skeleton className="mt-2 h-3 w-5/6" />
        </Card>
        <Card padding="none">
          <EmptyState
            icon={<ReceiptText />}
            title="No expenses this month"
            description="Expenses your moderator adds will show up here with your share."
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  setSheetOpen(true);
                }}
              >
                Open sample sheet
              </Button>
            }
          />
        </Card>
      </div>
      <Sheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title="Pay Priya"
        description="Settles your share of October expenses."
        footer={
          <Button
            fullWidth
            size="lg"
            onClick={() => {
              setSheetOpen(false);
              toast('Marked as paid — waiting for confirmation', 'info');
            }}
          >
            I've paid ₹860.33
          </Button>
        }
      >
        <Card tone="sunken" className="flex flex-col gap-2">
          <div className="text-small flex justify-between">
            <span className="text-ink-muted">UPI ID</span>
            <span className="font-medium">priya@okaxis</span>
          </div>
          <div className="text-small flex justify-between">
            <span className="text-ink-muted">Amount</span>
            <Amount paise={86033n} />
          </div>
        </Card>
        <p className="text-small text-ink-muted mt-4">
          On a phone, drag the handle down to close. Escape and the close button work everywhere.
        </p>
      </Sheet>
    </Section>
  );
}
