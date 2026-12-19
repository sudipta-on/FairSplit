import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { billRunKey, fetchBillRun, fetchPublishedBill, type BillRun, type Member } from './api';

export const publishedBillKey = (memberId: string, month: string) =>
  ['bill', 'published', memberId, month] as const;
export const liveBillKey = (memberId: string, month: string) => ['bill', 'live', memberId, month] as const;

/**
 * Members only see bills their moderator generated. Before opening one, check there is any:
 * with none, say so in a toast instead of opening an empty sheet.
 */
export function useBillGate() {
  const queryClient = useQueryClient();
  return async (member: Member, month: string): Promise<boolean> => {
    try {
      const result = await queryClient.query({
        queryKey: publishedBillKey(member.id, month),
        queryFn: () => fetchPublishedBill(member.id, month),
        staleTime: 15_000,
      });
      if (result.status !== 'none') return true;
      toast(
        'Bill not generated yet',
        'error',
        'Your moderator hasn’t generated a bill yet. You’ll get an alert as soon as they do.',
      );
    } catch (error) {
      toast('Couldn’t open the bill', 'error', error instanceof Error ? error.message : undefined);
    }
    return false;
  };
}

const when = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

export function useBillRun(groupId: string, month: string, enabled = true) {
  return useQuery({
    queryKey: billRunKey(groupId, month),
    queryFn: () => fetchBillRun(groupId, month),
    enabled,
  });
}

/** One line on where the month's bills stand, for moderators. */
export function billRunLabel(run: BillRun | undefined): { tone: 'draft' | 'ready' | 'stale'; text: string } {
  if (!run?.generatedAt)
    return { tone: 'draft', text: 'Not generated yet. Members can’t see or pay this bill.' };
  const at = when.format(new Date(run.generatedAt));
  if (run.changed)
    return { tone: 'stale', text: `Generated ${at}. Expenses changed since, so generate again.` };
  return { tone: 'ready', text: `Generated ${at}${run.by ? ` by ${run.by}` : ''}. Members can see and pay.` };
}
