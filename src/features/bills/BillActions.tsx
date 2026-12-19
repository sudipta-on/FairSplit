import { useState, type ReactNode } from 'react';
import { ClipboardCopy, Copy, Download, HandCoins, Share2, Smartphone } from 'lucide-react';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import type { Bill } from '@/features/groups/api';
import { whatsappUrl } from '@/features/groups/credentials';
import { drawBillImage } from './billImage';
import { billMessage, billText, summarizeBill } from './summary';

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
}

function billFileName(bill: Bill) {
  const slug = `${bill.memberName}-${bill.month.slice(0, 7)}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  return `fairsplit-bill-${slug}.png`;
}

/** Copying images needs the async Clipboard API with ClipboardItem (Chrome, Edge, Safari, Firefox 127+). */
const canCopyImage = () =>
  typeof window !== 'undefined' &&
  typeof window.ClipboardItem === 'function' &&
  'clipboard' in navigator &&
  typeof navigator.clipboard.write === 'function';

type Busy = 'image' | 'download' | 'share' | 'text' | null;

function useBusy() {
  const [busy, setBusy] = useState<Busy>(null);
  const run = async (kind: Exclude<Busy, null>, work: () => Promise<void>, failure: string) => {
    setBusy(kind);
    try {
      await work();
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError'))
        toast(failure, 'error', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
}

function CornerButton({
  label,
  icon,
  busy,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={busy}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-[10px] bg-white/10 text-white/90 ring-1 ring-white/20 transition-colors ring-inset hover:bg-white/20 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60 [&_svg]:size-4"
    >
      {busy ? <Spinner className="size-4" /> : icon}
    </button>
  );
}

/** The statement's two corner buttons: copy the bill as a PNG, and download it. */
export function BillCornerActions({ bill }: { bill: Bill }) {
  const { busy, run } = useBusy();

  const copyImage = () =>
    run(
      'image',
      async () => {
        // Safari wants the ClipboardItem made straight away, holding a promise of the image.
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': drawBillImage(bill) })]);
        toast('Bill image copied', 'success', 'Paste it into a chat or document.');
      },
      "Couldn't copy the image",
    );

  const saveImage = () =>
    run(
      'download',
      async () => {
        download(await drawBillImage(bill), billFileName(bill));
        toast('Bill image downloaded', 'success');
      },
      "Couldn't make the image",
    );

  return (
    <>
      {canCopyImage() && (
        <CornerButton
          label="Copy PNG"
          icon={<Copy />}
          busy={busy === 'image'}
          onClick={() => void copyImage()}
        />
      )}
      <CornerButton
        label="Download PNG"
        icon={<Download />}
        busy={busy === 'download'}
        onClick={() => void saveImage()}
      />
    </>
  );
}

/**
 * Who gets "Pay now": `live` for the person the bill is for, `sample` in the sample group (it
 * explains instead of opening a UPI app), `off` for a moderator looking at someone else's bill.
 */
export type PayMode = 'live' | 'sample' | 'off';

/**
 * Pay now, Share image and Copy text. Pay now opens the bill's UPI link, the same one inside the
 * QR code. The UPI app only fills in the payment for the payer to approve, so nothing here marks
 * anything as paid. When the member gets money back or owes nothing, a floating alert says so.
 */
export function BillActionButtons({
  bill,
  getLink,
  pay,
  className,
}: {
  bill: Bill;
  /** The bill's read-only link, or null where none can be made (the text then goes without one). */
  getLink: () => Promise<string | null>;
  pay: PayMode;
  className?: string | undefined;
}) {
  const { busy, run } = useBusy();
  const s = summarizeBill(bill);
  const collector = bill.collector?.name ?? null;

  const share = () =>
    run(
      'share',
      async () => {
        const link = await getLink();
        const message = link !== null ? billMessage(bill, link) : billText(bill, null);
        const blob = await drawBillImage(bill);
        const file = new File([blob], billFileName(bill), { type: 'image/png' });
        if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({ files: [file], text: message });
            return;
          } catch (e) {
            if (e instanceof DOMException && e.name === 'AbortError') return;
          }
        }
        // Desktop: WhatsApp can't take a file from a link, so the image downloads for attaching.
        download(blob, file.name);
        window.open(whatsappUrl(message), '_blank', 'noopener,noreferrer');
        toast(
          'Bill image downloaded',
          'success',
          link !== null
            ? 'WhatsApp opened with the message and the bill link. Attach the downloaded image to send it too.'
            : 'WhatsApp opened with the message. Attach the downloaded image to send it too.',
        );
      },
      "Couldn't share the bill",
    );

  const copyText = () =>
    run(
      'text',
      async () => {
        const link = await getLink();
        await navigator.clipboard.writeText(billText(bill, link));
        toast(
          'Bill text copied',
          'success',
          link !== null
            ? 'The bill link is included. Paste it into any chat or email.'
            : 'Paste it into any chat or email.',
        );
      },
      "Couldn't copy the text",
    );

  const explain = () => {
    if (s.outcome.kind === 'receive') {
      toast(
        `You get ${s.outcome.value} back`,
        'success',
        'There’s nothing for you to pay. Your moderator records it when the group pays you back.',
      );
    } else if (s.outcome.kind === 'settled') {
      toast('Nothing to pay', 'info', 'This bill is settled.');
    } else if (pay === 'sample') {
      toast(
        'Sample bill',
        'info',
        `On a real bill, Pay now opens your UPI app with ${s.outcome.value} filled in. Nothing is paid here.`,
      );
    } else {
      toast(
        'No UPI ID to pay to yet',
        'warning',
        collector !== null
          ? `Pay ${collector} directly, or ask them to add a UPI ID.`
          : 'Ask your moderator who to pay.',
      );
    }
  };

  const due = s.outcome.kind === 'due';
  const payButton =
    pay === 'off' ? null : pay === 'live' && s.upi !== null ? (
      <a
        href={s.upi}
        className={buttonClasses({ size: 'lg', fullWidth: true })}
        onClick={() => {
          toast(
            'Finish the payment in your UPI app',
            'info',
            'If no app opened, scan the QR code on the bill with your phone. It counts once your moderator records it.',
          );
        }}
      >
        <Smartphone className="size-5" aria-hidden="true" />
        Pay now
      </a>
    ) : (
      <Button
        size="lg"
        fullWidth
        variant={due ? 'primary' : 'secondary'}
        leadingIcon={due ? <Smartphone className="size-5" /> : <HandCoins className="size-5" />}
        onClick={explain}
      >
        Pay now
      </Button>
    );

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {payButton}
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="secondary"
          className="px-3"
          loading={busy === 'share'}
          leadingIcon={<Share2 className="size-4" />}
          disabled={busy === 'share'}
          onClick={() => void share()}
        >
          Share image
        </Button>
        <Button
          variant="secondary"
          className="px-3"
          loading={busy === 'text'}
          leadingIcon={<ClipboardCopy className="size-4" />}
          disabled={busy === 'text'}
          onClick={() => void copyText()}
        >
          Copy text
        </Button>
      </div>
    </div>
  );
}
