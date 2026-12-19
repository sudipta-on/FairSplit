import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { toast } from '@/components/ui/Toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAlerts } from '@/features/alerts/useAlerts';
import { Archive, CircleCheck, Plus, TrendingDown, Undo2, UserPlus, Wallet } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Segmented } from '@/components/ui/Segmented';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import { formatPaise } from '@/lib/money';
import { StaffPage } from '@/features/staff/StaffShell';
import {
  alertKeys,
  fetchHistory,
  groupKeys,
  ledgerRow,
  monthLabel,
  noActivity,
  resolveReimbursement,
  type Dashboard,
  type Expense,
  type Member,
} from './api';
import { BillSheet } from './BillSheet';
import { useBillGate } from './billKeys';
import { GenerateBillsButton } from './GenerateBills';
import { DuesChart, SpendingChart } from './charts';
import { ExpenseDetailSheet } from './ExpenseDetailSheet';
import { ExpenseSheet, type ExpensePrefill } from './ExpenseSheet';
import { GroupPicker } from './GroupPicker';
import { LedgerPanel } from './LedgerView';
import { AddMemberSheet } from './MembersView';
import { MemberHome } from './MemberHome';
import { MonthPicker } from './MonthPicker';
import { RenameGroupButton } from './RenameGroup';
import { ExpenseList } from './ExpenseList';
import { useDashboard, useGroupScope, useMonthParam } from './scope';

type View = 'group' | 'members';

export function DashboardView() {
  const { group, isModerator, groupPath } = useGroupScope();
  const [month, setMonth] = useMonthParam();
  const dashboard = useDashboard(group.id, month);
  const history = useQuery({ queryKey: groupKeys.history(group.id), queryFn: () => fetchHistory(group.id) });
  const activeMonths = useMemo(() => new Set(history.data?.map((h) => h.month)), [history.data]);

  const queryClient = useQueryClient();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [viewing, setViewing] = useState<Expense | null>(null);
  const [addingMember, setAddingMember] = useState(false);
  const [billFor, setBillFor] = useState<Member | null>(null);
  const billGate = useBillGate();

  const data = dashboard.data;
  const closed = data?.closedAt !== null && data?.closedAt !== undefined;
  const writable = isModerator && group.status === 'active';
  const canEditMonth = writable && !closed;

  // The dashboard's view lives in the URL (?view=members) so it survives reloads.
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'members' ? 'members' : 'group';
  // Members always see their own dashboard; moderators see it for any member in "Member view".
  const memberHome = !isModerator || view === 'members';
  const asParam = params.get('as');
  const previewId = isModerator
    ? (data?.members.find((m) => m.id === asParam && m.status !== 'inactive')?.id ??
      data?.members.find((m) => m.role !== 'moderator' && m.status !== 'inactive')?.id ??
      data?.me.memberId)
    : undefined;
  const setView = (next: View) => {
    setParams(
      (prev) => {
        const copy = new URLSearchParams(prev);
        if (next === 'group') {
          copy.delete('view');
          copy.delete('as');
        } else copy.set('view', next);
        return copy;
      },
      { replace: true },
    );
  };

  // The phone tab bar's "+" opens this page with ?add=expense: open the form once the month loads.
  const wantsAdd = params.get('add') === 'expense';
  const ready = data !== undefined && !dashboard.isPlaceholderData;
  const [handledAdd, setHandledAdd] = useState(false);
  if (wantsAdd && ready && !handledAdd) {
    setHandledAdd(true);
    if (canEditMonth) {
      setEditing(null);
      setEditorOpen(true);
    }
  }
  if (!wantsAdd && handledAdd) setHandledAdd(false);
  useEffect(() => {
    if (!wantsAdd || !ready) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('add');
        return next;
      },
      { replace: true },
    );
    if (!canEditMonth && isModerator)
      toast(
        "Expenses can't be added right now",
        'warning',
        closed ? `${monthLabel(month)} is closed. Reopen it from History first.` : 'This group is read-only.',
      );
  }, [wantsAdd, ready, canEditMonth, isModerator, closed, month, setParams]);

  // "Add as expense" on a member's request (from the alerts) opens the form already filled in.
  const reimburseId = isModerator ? params.get('reimburse') : null;
  const alerts = useAlerts();
  const [prefill, setPrefill] = useState<{ requestId: string; values: ExpensePrefill } | null>(null);
  const [reimburseHandled, setReimburseHandled] = useState<{ id: string; problem: string | null } | null>(
    null,
  );
  if (reimburseId !== null && ready && alerts.data !== undefined && reimburseHandled?.id !== reimburseId) {
    const found = alerts.data.items.find((a) => a.request?.id === reimburseId)?.request ?? null;
    const problem =
      !found || found.status !== 'open'
        ? 'answered'
        : !canEditMonth
          ? closed
            ? `${monthLabel(month)} is closed. Reopen it from History first.`
            : 'This group is read-only.'
          : null;
    setReimburseHandled({ id: reimburseId, problem });
    if (found && problem === null) {
      const who = data.members.find((m) => m.id === found.memberId)?.name ?? 'a member';
      setPrefill({
        requestId: found.id,
        values: {
          title: found.title,
          amount: found.amount,
          date: found.spentOn,
          payerId: found.memberId,
          notes: `Paid by ${who}, added from their request to be paid back.`,
        },
      });
      setEditing(null);
      setEditorOpen(true);
    }
  }
  useEffect(() => {
    if (reimburseId === null || reimburseHandled?.id !== reimburseId) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('reimburse');
        return next;
      },
      { replace: true },
    );
    if (reimburseHandled.problem === 'answered') toast('That request was already answered', 'info');
    else if (reimburseHandled.problem !== null)
      toast("Expenses can't be added right now", 'warning', reimburseHandled.problem);
  }, [reimburseId, reimburseHandled, setParams]);

  const openEditor = (expense: Expense | null) => {
    setPrefill(null);
    setViewing(null);
    setEditing(expense);
    setEditorOpen(true);
  };

  return (
    <StaffPage>
      <div className="flex flex-col gap-4 pb-6 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <p className="text-small text-ink-muted flex items-center gap-2">
            <span className="tabular">{group.code}</span>
            {group.status !== 'active' && (
              <Badge tone="pending">{group.status === 'suspended' ? 'Read-only' : 'Archived'}</Badge>
            )}
          </p>
          <div className="mt-1 flex items-center gap-1">
            <h1 className="font-display text-headline min-w-0 truncate font-semibold">{group.name}</h1>
            <RenameGroupButton />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isModerator && (
            <Segmented
              label="Dashboard view"
              value={view}
              onChange={setView}
              options={[
                { value: 'group', label: 'Overview' },
                { value: 'members', label: 'Member view' },
              ]}
            />
          )}
          <GroupPicker />
          <MonthPicker month={month} onChange={setMonth} activeMonths={activeMonths} />
        </div>
      </div>

      {writable && !memberHome && (
        <div className="mb-6 flex flex-wrap gap-2">
          {/* Phones use the + in the tab bar instead. */}
          <div className="hidden md:block">
            <Button
              leadingIcon={<Plus className="size-4" />}
              disabled={closed}
              onClick={() => {
                openEditor(null);
              }}
            >
              Add expense
            </Button>
          </div>
          <Button
            variant="secondary"
            leadingIcon={<UserPlus className="size-4" />}
            onClick={() => {
              setAddingMember(true);
            }}
          >
            Add member
          </Button>
          <GenerateBillsButton groupId={group.id} month={month} />
        </div>
      )}

      {closed && (
        <div className="bg-surface-sunken rounded-card mb-6 flex items-start gap-3 p-4">
          <Archive className="text-ink-muted mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <div className="text-small">
            <p className="font-medium">{monthLabel(month)} is closed and archived</p>
            <p className="text-ink-muted">
              Its expenses can be viewed but not changed.
              {isModerator && (
                <>
                  {' '}
                  <Link
                    to={groupPath('history')}
                    className="text-accent font-medium underline-offset-2 hover:underline"
                  >
                    Reopen it from History
                  </Link>{' '}
                  to make changes.
                </>
              )}
            </p>
          </div>
        </div>
      )}

      {dashboard.isPending ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="rounded-card h-56" />
          <Skeleton className="rounded-card h-56" />
          <Skeleton className="rounded-card h-72 md:col-span-2" />
        </div>
      ) : dashboard.isError || !data ? (
        <Card padding="lg">
          <p className="font-medium">Couldn&apos;t load this month.</p>
          <p className="text-small text-ink-muted mt-1">{dashboard.error.message}</p>
          <Button className="mt-4" variant="secondary" onClick={() => void dashboard.refetch()}>
            Try again
          </Button>
        </Card>
      ) : (
        <div
          className={cn(
            'flex flex-col gap-5 transition-opacity',
            dashboard.isPlaceholderData && 'opacity-60',
          )}
        >
          {memberHome ? (
            <MemberHome
              data={data}
              memberId={previewId ?? data.me.memberId}
              preview={
                isModerator
                  ? {
                      onChange: (id) => {
                        setParams(
                          (prev) => {
                            const copy = new URLSearchParams(prev);
                            copy.set('as', id);
                            return copy;
                          },
                          { replace: true },
                        );
                      },
                    }
                  : undefined
              }
              onBill={(member) => {
                void billGate(member, month).then((ok) => {
                  if (ok) setBillFor(member);
                });
              }}
              onOpen={setViewing}
            />
          ) : (
            <>
              <AtAGlance data={data} />
              <div className="grid grid-cols-1 gap-5 md:grid-cols-[1.35fr_1fr] [&>*]:min-w-0">
                <SpendingChart data={data} />
                <DuesChart data={data} />
              </div>
              <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1.35fr_1fr] [&>*]:min-w-0">
                <ExpenseList
                  data={data}
                  title="Expense Log"
                  onOpen={setViewing}
                  onEdit={canEditMonth ? openEditor : undefined}
                  emptyAction={
                    canEditMonth ? (
                      <Button
                        leadingIcon={<Plus className="size-4" />}
                        onClick={() => {
                          openEditor(null);
                        }}
                      >
                        Add the first expense
                      </Button>
                    ) : undefined
                  }
                />
                <LedgerPanel data={data} variant="short" />
              </div>
            </>
          )}
        </div>
      )}

      {data && (
        <>
          <ExpenseSheet
            open={editorOpen}
            onOpenChange={(open) => {
              setEditorOpen(open);
              if (!open) setPrefill(null);
            }}
            prefill={prefill?.values}
            onSaved={
              prefill
                ? async () => {
                    await resolveReimbursement(prefill.requestId, 'added', '').catch((e: unknown) => {
                      toast(
                        "The expense was added, but the request wasn't marked as answered",
                        'warning',
                        e instanceof Error ? e.message : undefined,
                      );
                    });
                    await queryClient.invalidateQueries({ queryKey: alertKeys.mine });
                  }
                : undefined
            }
            dashboard={data}
            expense={editing}
            month={month}
          />
          <ExpenseDetailSheet
            expense={viewing}
            dashboard={data}
            canEdit={canEditMonth}
            onClose={() => {
              setViewing(null);
            }}
            onEdit={openEditor}
            viewAs={isModerator && memberHome ? (previewId ?? undefined) : undefined}
          />
          <BillSheet
            member={billFor}
            people={
              isModerator && !memberHome ? data.members.filter((m) => m.status !== 'inactive') : undefined
            }
            source={memberHome ? 'published' : 'live'}
            pay={isModerator ? 'off' : 'live'}
            initialMonth={month}
            onClose={() => {
              setBillFor(null);
            }}
          />
        </>
      )}
      {writable && (
        <AddMemberSheet
          open={addingMember}
          onOpenChange={setAddingMember}
          groupId={group.id}
          groupName={group.name}
        />
      )}
    </StaffPage>
  );
}

/** The month in four numbers: spent, still due, to pay back, and payments recorded. */
function AtAGlance({ data }: { data: Dashboard }) {
  const rows = data.members
    .filter((m) => m.status !== 'inactive')
    .map((m) => ledgerRow(m.id, data.activity.get(m.id) ?? noActivity));
  const spent = data.expenses.reduce((sum, e) => sum + e.amount, 0n);
  const owing = rows.filter((r) => r.closing < 0n && r.memberId !== data.group.collectorId);
  const owed = rows.filter((r) => r.closing > 0n && r.memberId !== data.group.collectorId);
  const payments = data.settlements.filter((x) => x.voidedAt === null);
  const tiles = [
    {
      icon: <Wallet />,
      label: 'Spent',
      value: formatPaise(spent),
      note: `${String(data.expenses.length)} ${data.expenses.length === 1 ? 'expense' : 'expenses'}`,
      tone: '',
    },
    {
      icon: <TrendingDown />,
      label: 'Still due',
      value: formatPaise(owing.reduce((sum, r) => sum - r.closing, 0n)),
      note:
        owing.length === 0
          ? 'Nobody owes'
          : `from ${String(owing.length)} ${owing.length === 1 ? 'person' : 'people'}`,
      tone: owing.length > 0 ? 'text-owe' : '',
    },
    {
      icon: <Undo2 />,
      label: 'To pay back',
      value: formatPaise(owed.reduce((sum, r) => sum + r.closing, 0n)),
      note:
        owed.length === 0
          ? 'No refunds'
          : `to ${String(owed.length)} ${owed.length === 1 ? 'person' : 'people'}`,
      tone: owed.length > 0 ? 'text-receive' : '',
    },
    {
      icon: <CircleCheck />,
      label: 'Payments recorded',
      value: formatPaise(payments.reduce((sum, x) => sum + x.amount, 0n)),
      note: `${String(payments.length)} this month`,
      tone: '',
    },
  ];
  return (
    <section aria-label="At a glance" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <Card key={t.label} padding="none" className="p-4">
          <p className="text-small text-ink-muted flex items-center gap-2">
            <span className="text-ink-subtle [&_svg]:size-4" aria-hidden="true">
              {t.icon}
            </span>
            {t.label}
          </p>
          <p className={cn('font-display tabular mt-2 text-[1.35rem] leading-tight font-semibold', t.tone)}>
            {t.value}
          </p>
          <p className="text-caption text-ink-muted mt-0.5">{t.note}</p>
        </Card>
      ))}
    </section>
  );
}
