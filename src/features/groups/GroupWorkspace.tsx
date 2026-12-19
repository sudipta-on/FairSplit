import { useEffect, useMemo } from 'react';
import { Navigate, Route, Routes, useMatch, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  BookOpenText,
  CircleUserRound,
  History,
  LayoutDashboard,
  Plus,
  ReceiptText,
  Settings2,
  UserCog,
  UsersRound,
  Wallet,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { AccountPage } from '@/features/account/AccountPage';
import { StaffGate } from '@/features/staff/StaffGate';
import { StaffPage, StaffShell, type QuickAction, type StaffNavItem } from '@/features/staff/StaffShell';
import type { StaffStatus } from '@/services/staffAuth';
import { fetchMyGroups, groupKeys, type GroupSummary } from './api';
import { BillsView } from './BillsView';
import { DashboardView } from './DashboardView';
import { DirectoryView } from './DirectoryView';
import { HistoryView } from './HistoryView';
import { LedgerView } from './LedgerView';
import { MembersView } from './MembersView';
import { PaymentsView } from './PaymentsView';
import { GroupScopeProvider, type WorkspaceBase } from './scope';
import { SettingsView } from './SettingsView';

type Kind = 'moderator' | 'member';

const lastGroupKey = (kind: Kind) => `fairsplit:last-group:${kind}`;

function readLastGroup(kind: Kind): string | null {
  try {
    return localStorage.getItem(lastGroupKey(kind));
  } catch {
    return null;
  }
}

/**
 * The moderator workspace (/moderator) and the member workspace (/me): the same screens, with the
 * moderator's tools shown only to moderators. Every action is checked again by the database.
 */
export function GroupWorkspace({ kind }: { kind: Kind }) {
  return (
    <StaffGate workspace={kind}>
      {({ session, staff, staffId }) => (
        <Workspace kind={kind} staff={staff} staffId={staffId} email={session.user.email ?? ''} />
      )}
    </StaffGate>
  );
}

function Workspace({
  kind,
  staff,
  staffId,
  email,
}: {
  kind: Kind;
  staff: StaffStatus;
  staffId: string;
  email: string;
}) {
  const base: WorkspaceBase = kind === 'moderator' ? '/moderator' : '/me';
  const groups = useQuery({ queryKey: groupKeys.list(), queryFn: fetchMyGroups });
  const mine = useMemo(() => groups.data?.filter((g) => g.role === kind) ?? [], [groups.data, kind]);
  const routeGroupId = useMatch(`${base}/g/:groupId/*`)?.params.groupId;
  const stored = readLastGroup(kind);
  const currentId =
    (routeGroupId !== undefined && mine.some((g) => g.id === routeGroupId) ? routeGroupId : undefined) ??
    mine.find((g) => g.id === stored)?.id ??
    mine[0]?.id;

  useEffect(() => {
    if (routeGroupId === undefined || !mine.some((g) => g.id === routeGroupId)) return;
    try {
      localStorage.setItem(lastGroupKey(kind), routeGroupId);
    } catch {
      // Private browsing: the group just won't be remembered.
    }
  }, [routeGroupId, mine, kind]);

  // Phone tab bars: moderators get Dashboard, Members, +, Payments and More (the rest); members get
  // Dashboard, Bills, Members and Profile. Wide screens list every section in the sidebar.
  const items: StaffNavItem[] = [];
  if (currentId !== undefined) {
    const g = `${base}/g/${currentId}`;
    items.push({ to: g, label: 'Dashboard', icon: <LayoutDashboard />, end: true, section: 'Group' });
    if (kind === 'moderator')
      items.push(
        { to: `${g}/members`, label: 'Members', icon: <UsersRound />, section: 'Group' },
        { to: `${g}/payments`, label: 'Payments', icon: <Wallet />, section: 'Money' },
        { to: `${g}/ledger`, label: 'Monthly ledger', icon: <BookOpenText />, section: 'Money' },
        { to: `${g}/history`, label: 'History', icon: <History />, section: 'Money' },
        { to: `${g}/settings`, label: 'Settings', icon: <Settings2 />, section: 'Manage' },
      );
    else
      items.push(
        { to: `${g}/bills`, label: 'Bills', icon: <ReceiptText />, section: 'Group' },
        { to: `${g}/members`, label: 'Members', icon: <UsersRound />, section: 'Group' },
        { to: `${g}/history`, label: 'History', icon: <History />, mobile: false, section: 'Group' },
      );
  }
  items.push(
    kind === 'moderator'
      ? { to: `${base}/account`, label: 'Account', icon: <UserCog />, section: 'You' }
      : { to: `${base}/account`, label: 'Profile', icon: <CircleUserRound />, section: 'You' },
  );

  // Moderators get a quick "Add expense" button in the middle of the phone tab bar.
  const current = mine.find((g) => g.id === currentId);
  const quickAction: QuickAction | undefined =
    kind === 'moderator' && current?.status === 'active'
      ? { to: `${base}/g/${current.id}?add=expense`, label: 'Add expense', icon: <Plus strokeWidth={2.5} /> }
      : undefined;

  const groupsReady = groups.isSuccess;

  return (
    <StaffShell workspace={kind} staff={staff} staffId={staffId} items={items} quickAction={quickAction}>
      <Routes>
        <Route
          index
          element={
            !groupsReady ? (
              <GroupsState loading={groups.isPending} onRetry={() => void groups.refetch()} />
            ) : currentId !== undefined ? (
              <Navigate to={`g/${currentId}`} replace />
            ) : (
              <NoGroups kind={kind} />
            )
          }
        />
        <Route
          path="g/:groupId/*"
          element={
            !groupsReady ? (
              <GroupsState loading={groups.isPending} onRetry={() => void groups.refetch()} />
            ) : (
              <GroupRoutes base={base} kind={kind} groups={mine} />
            )
          }
        />
        <Route path="account" element={<AccountPage email={email} signInName={staffId} />} />
        <Route path="*" element={<Navigate to={base} replace />} />
      </Routes>
    </StaffShell>
  );
}

function GroupRoutes({ base, kind, groups }: { base: WorkspaceBase; kind: Kind; groups: GroupSummary[] }) {
  const { groupId } = useParams();
  const group = groups.find((g) => g.id === groupId);
  if (!group) return <Navigate to={base} replace />;
  const path = `${base}/g/${group.id}`;
  return (
    <GroupScopeProvider
      value={{
        base,
        group,
        groups,
        isModerator: kind === 'moderator',
        groupPath: (section) => (section ? `${path}/${section}` : path),
      }}
    >
      <Routes>
        <Route index element={<DashboardView />} />
        <Route path="members" element={kind === 'moderator' ? <MembersView /> : <DirectoryView />} />
        <Route path="history" element={<HistoryView />} />
        <Route path="bills" element={<BillsView />} />
        {kind === 'moderator' && <Route path="settings" element={<SettingsView />} />}
        {kind === 'moderator' && <Route path="payments" element={<PaymentsView />} />}
        {kind === 'moderator' && <Route path="ledger" element={<LedgerView />} />}
        <Route path="*" element={<Navigate to={path} replace />} />
      </Routes>
    </GroupScopeProvider>
  );
}

function GroupsState({ loading, onRetry }: { loading: boolean; onRetry: () => void }) {
  return (
    <StaffPage>
      {loading ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-10 w-64 rounded-xl" />
          <Skeleton className="rounded-card h-40" />
        </div>
      ) : (
        <Card padding="lg">
          <p className="font-medium">Couldn&apos;t load your groups.</p>
          <p className="text-small text-ink-muted mt-1">Check your connection, then try again.</p>
          <Button className="mt-4" variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        </Card>
      )}
    </StaffPage>
  );
}

function NoGroups({ kind }: { kind: Kind }) {
  return (
    <StaffPage>
      <Card padding="none">
        <EmptyState
          icon={<UsersRound />}
          title="No active groups"
          description={
            kind === 'moderator'
              ? 'Groups you moderate show here once they are set up.'
              : 'Groups you belong to show here once your moderator adds you.'
          }
        />
      </Card>
    </StaffPage>
  );
}
