import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Pencil, Trash2 } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import { formatPaise } from '@/lib/money';
import {
  dayLabel,
  deleteExpense,
  fetchExpenseHistory,
  groupKeys,
  splitMethodLabel,
  type Dashboard,
  type Expense,
} from './api';
import { ExpenseIcon } from './scope';

const timeFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

export function ExpenseDetailSheet({
  expense,
  dashboard,
  canEdit,
  onClose,
  onEdit,
  viewAs,
}: {
  expense: Expense | null;
  dashboard: Dashboard;
  /** Moderator, open month, active group. The server checks again. */
  canEdit: boolean;
  /**
   * Show the expense as this member sees it: only their own share and payment. Set in a
   * moderator's "Member view" so the preview matches what the member gets from the server.
   */
  viewAs?: string | undefined;
  onClose: () => void;
  onEdit: (expense: Expense) => void;
}) {
  // Keep showing the last expense while the sheet animates closed.
  const [shown, setShown] = useState(expense);
  if (expense && expense !== shown) setShown(expense);

  return (
    <Sheet
      open={expense !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={shown?.title ?? 'Expense'}
      {...(shown ? { description: dayLabel(shown.date) } : {})}
    >
      {shown && (
        <Detail
          key={shown.id}
          expense={shown}
          dashboard={dashboard}
          canEdit={canEdit && viewAs === undefined}
          onClose={onClose}
          onEdit={onEdit}
          viewAs={viewAs}
        />
      )}
    </Sheet>
  );
}

function Detail({
  expense,
  dashboard,
  canEdit,
  onClose,
  onEdit,
  viewAs,
}: {
  expense: Expense;
  dashboard: Dashboard;
  canEdit: boolean;
  onClose: () => void;
  onEdit: (expense: Expense) => void;
  viewAs: string | undefined;
}) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const members = new Map(dashboard.members.map((m) => [m.id, m]));
  const me = viewAs ?? dashboard.me.memberId;
  // The full split is for moderators in their own view; members (and Member view) see only theirs.
  const showAll = dashboard.me.role === 'moderator' && viewAs === undefined;
  const nameOf = (id: string) => (id === me ? 'You' : (members.get(id)?.name ?? 'Former member'));

  const history = useQuery({
    queryKey: groupKeys.expense(expense.id),
    queryFn: () => fetchExpenseHistory(expense.id),
    enabled: showHistory,
  });

  const remove = useMutation({
    mutationFn: () => deleteExpense(expense.id, expense.version),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: groupKeys.all });
      toast('Expense deleted', 'success', 'Balances have been updated.');
      onClose();
    },
    onError: (error) => {
      toast("Expense wasn't deleted", 'error', error.message);
    },
  });

  const myShare = expense.shares.find((s) => s.memberId === me)?.amount ?? 0n;
  const myPaid = expense.payers.filter((p) => p.memberId === me).reduce((sum, p) => sum + p.amount, 0n);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        <ExpenseIcon className="size-12" />
        <div className="min-w-0 flex-1">
          <p className="font-display text-[2rem] leading-none font-semibold tracking-tight tabular-nums">
            {formatPaise(expense.amount)}
          </p>
          <p className="text-small text-ink-muted mt-1.5">
            Your share {formatPaise(myShare)}
            {expense.version > 1 && ', edited'}
          </p>
        </div>
      </div>

      {showAll ? (
        <section aria-label="Paid by">
          <h3 className="text-small text-ink-muted mb-2 font-medium">Paid by</h3>
          <ul className="flex flex-col gap-2">
            {expense.payers.map((p) => (
              <li key={p.memberId} className="flex items-center gap-3">
                <Avatar
                  name={members.get(p.memberId)?.name ?? '?'}
                  avatarId={members.get(p.memberId)?.avatarId ?? null}
                  size="sm"
                />
                <span className="flex-1 font-medium">{nameOf(p.memberId)}</span>
                <span className="tabular font-medium">{formatPaise(p.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        // Members never learn who else paid (the server leaves it out); only what they paid.
        myPaid > 0n && (
          <p className="bg-receive/10 text-receive rounded-control flex items-center justify-between gap-3 px-3.5 py-2.5 font-medium">
            <span>You paid</span>
            <span className="tabular">{formatPaise(myPaid)}</span>
          </p>
        )
      )}

      {showAll ? (
        <section aria-label="Split">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-small text-ink-muted font-medium">Split between</h3>
            <Badge tone="accent">{splitMethodLabel[expense.method]}</Badge>
          </div>
          <ul className="border-line divide-line rounded-control divide-y border">
            {expense.shares.map((s) => (
              <li key={s.memberId} className="flex items-center gap-3 px-3 py-2.5">
                <Avatar
                  name={members.get(s.memberId)?.name ?? '?'}
                  avatarId={members.get(s.memberId)?.avatarId ?? null}
                  size="xs"
                />
                <span className="text-small flex-1">{nameOf(s.memberId)}</span>
                {expense.method === 'shares' && s.weight !== null && (
                  <span className="text-caption text-ink-muted tabular">{Number(s.weight)}×</span>
                )}
                {expense.method === 'percent' && s.weight !== null && (
                  <span className="text-caption text-ink-muted tabular">{Number(s.weight)}%</span>
                )}
                {expense.method === 'exact_rest' && (
                  <span className="text-caption text-ink-muted">{s.kind === 'fixed' ? 'set' : 'rest'}</span>
                )}
                <span className="tabular text-small w-24 text-right font-medium">
                  {formatPaise(s.amount)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        // Members see only their own part; other people's shares stay with the moderator.
        <section
          aria-label="Split"
          className="border-line rounded-control flex items-center justify-between gap-3 border px-3.5 py-3"
        >
          <span className="text-small text-ink-muted">
            {splitMethodLabel[expense.method]} between {expense.shareCount}{' '}
            {expense.shareCount === 1 ? 'person' : 'people'}
          </span>
          <span className="text-small font-medium">
            {myShare > 0n ? `Your share ${formatPaise(myShare)}` : 'You are not in this one'}
          </span>
        </section>
      )}

      {expense.notes !== null && expense.notes !== '' && (
        <section aria-label="Notes">
          <h3 className="text-small text-ink-muted mb-1 font-medium">Notes</h3>
          <p className="whitespace-pre-wrap">{expense.notes}</p>
        </section>
      )}

      <section aria-label="Changes">
        {!showHistory ? (
          <Button
            variant="ghost"
            size="sm"
            leadingIcon={<History className="size-4" />}
            onClick={() => {
              setShowHistory(true);
            }}
          >
            Show change history
          </Button>
        ) : history.isPending ? (
          <Skeleton className="h-16 rounded-xl" />
        ) : history.isError ? (
          <p className="text-small text-owe">Couldn&apos;t load the history.</p>
        ) : (
          <ol className="border-line flex flex-col gap-3 border-l pl-4">
            {history.data.map((v) => (
              <li key={v.version} className="text-small">
                <p className="font-medium">
                  {v.action === 'created' ? 'Added' : v.action === 'edited' ? 'Edited' : 'Deleted'}
                  {v.by !== null && <span className="text-ink-muted font-normal"> by {v.by}</span>}
                </p>
                <p className="text-ink-muted">
                  {timeFormat.format(new Date(v.createdAt))}: {v.snapshot.title},{' '}
                  {formatPaise(BigInt(v.snapshot.amount_paise))},{' '}
                  {splitMethodLabel[v.snapshot.split_method].toLowerCase()}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>

      {canEdit && (
        <div className="border-line flex flex-col gap-3 border-t pt-4">
          {confirming ? (
            <div className="bg-owe-soft rounded-control flex flex-col gap-3 p-4">
              <p className="text-small">
                Delete <strong>{expense.title}</strong>? Everyone&apos;s balance changes back. The change
                history keeps a record.
              </p>
              <div className="flex gap-2">
                <Button
                  variant="danger"
                  loading={remove.isPending}
                  onClick={() => {
                    remove.mutate();
                  }}
                >
                  Delete expense
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setConfirming(false);
                  }}
                >
                  Keep it
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button
                leadingIcon={<Pencil className="size-4" />}
                onClick={() => {
                  onEdit(expense);
                }}
              >
                Edit
              </Button>
              <Button
                variant="secondary"
                leadingIcon={<Trash2 className="size-4" />}
                onClick={() => {
                  setConfirming(true);
                }}
              >
                Delete
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
