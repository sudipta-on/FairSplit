import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, FileClock, Send } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import { alertKeys, billRunKey, generateBills, monthLabel, type BillRun } from './api';
import { billRunLabel, useBillRun } from './billKeys';

/**
 * "Generate bills" for a month: stores every member's statement as it is now and sends each of
 * them an alert. Until then members can't open that month's bill. Asks first.
 */
export function GenerateBillsButton({
  groupId,
  month,
  disabled,
  size = 'md',
  className,
}: {
  groupId: string;
  month: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const queryClient = useQueryClient();
  const run = useBillRun(groupId, month);
  const [asking, setAsking] = useState(false);
  const status = billRunLabel(run.data);
  const again = Boolean(run.data?.generatedAt);

  const generate = useMutation({
    mutationFn: () => generateBills(groupId, month),
    onSuccess: async (result) => {
      setAsking(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: billRunKey(groupId, month) }),
        queryClient.invalidateQueries({ queryKey: ['bill'] }),
        queryClient.invalidateQueries({ queryKey: alertKeys.mine }),
      ]);
      toast(
        result.times > 1 ? 'Bills generated again' : 'Bills generated',
        'success',
        `${String(result.members)} ${result.members === 1 ? 'member was' : 'members were'} sent an alert that the ${monthLabel(month)} bill is ready.`,
      );
    },
    onError: (error) => {
      toast('Bills weren’t generated', 'error', error.message);
    },
  });

  return (
    <>
      <Button
        size={size}
        variant={status.tone === 'ready' ? 'secondary' : 'primary'}
        className={className}
        disabled={disabled === true || run.isPending}
        leadingIcon={<Send className="size-4" />}
        onClick={() => {
          setAsking(true);
        }}
      >
        {again ? 'Generate again' : 'Generate bills'}
      </Button>
      <Sheet
        open={asking}
        onOpenChange={setAsking}
        title={`${again ? 'Generate again' : 'Generate bills'} for ${monthLabel(month)}`}
        description="Members see the bill, with the UPI code, only after you generate it."
      >
        <div className="flex flex-col gap-4">
          <BillRunNote run={run.data} />
          <ul className="text-small text-ink-muted flex list-disc flex-col gap-1.5 pl-5">
            <li>
              Every member’s statement is saved as it is now: expenses, shares and what they carry over.
            </li>
            <li>Each member gets an alert that their {monthLabel(month)} bill is ready.</li>
            <li>Payments you record later still count, so a paid bill stops asking for money.</li>
            <li>If you change an expense afterwards, generate again so members see the change.</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button
              loading={generate.isPending}
              leadingIcon={<Send className="size-4" />}
              onClick={() => {
                generate.mutate();
              }}
            >
              {again ? 'Generate and send again' : 'Generate and send'}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setAsking(false);
              }}
            >
              Not now
            </Button>
          </div>
        </div>
      </Sheet>
    </>
  );
}

export function BillRunNote({ run, className }: { run: BillRun | undefined; className?: string }) {
  const status = billRunLabel(run);
  const Icon = status.tone === 'ready' ? CircleCheck : status.tone === 'stale' ? CircleAlert : FileClock;
  return (
    <p
      className={cn(
        'text-small rounded-control flex items-start gap-2 px-3 py-2.5',
        status.tone === 'ready' && 'bg-receive-soft text-receive',
        status.tone === 'stale' && 'bg-pending-soft text-pending',
        status.tone === 'draft' && 'bg-surface-sunken text-ink-muted',
        className,
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{status.text}</span>
    </p>
  );
}
