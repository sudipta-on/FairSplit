import { Navigate, Route, Routes } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Inbox, LayoutDashboard, Mail, UserCog, UsersRound } from 'lucide-react';
import { AccountPage } from '@/features/account/AccountPage';
import { StaffGate } from '@/features/staff/StaffGate';
import { StaffShell, type StaffNavItem } from '@/features/staff/StaffShell';
import type { StaffStatus } from '@/services/staffAuth';
import { fetchRequests } from './api';
import { EmailView } from './EmailView';
import { GroupDetailView } from './GroupDetailView';
import { GroupsView } from './GroupsView';
import { OverviewView } from './OverviewView';
import { RequestsView } from './RequestsView';

function Console({ staff, staffId, email }: { staff: StaffStatus; staffId: string; email: string }) {
  const requests = useQuery({ queryKey: ['admin', 'requests'], queryFn: fetchRequests });
  const pending = requests.data?.filter((r) => r.status === 'pending' || r.status === 'needs_info').length;

  const items: StaffNavItem[] = [
    { to: '/admin', label: 'Overview', icon: <LayoutDashboard />, end: true, section: 'Console' },
    { to: '/admin/requests', label: 'Requests', icon: <Inbox />, badge: pending, section: 'Console' },
    { to: '/admin/groups', label: 'Groups', icon: <UsersRound />, section: 'Console' },
    { to: '/admin/email', label: 'Email', icon: <Mail />, section: 'Console' },
    { to: '/admin/account', label: 'Account', icon: <UserCog />, mobile: false, section: 'You' },
  ];

  return (
    <StaffShell workspace="admin" staff={staff} staffId={staffId} items={items}>
      <Routes>
        <Route index element={<OverviewView />} />
        <Route path="requests" element={<RequestsView />} />
        <Route path="groups" element={<GroupsView />} />
        <Route path="groups/:groupId" element={<GroupDetailView />} />
        <Route path="email" element={<EmailView />} />
        <Route path="account" element={<AccountPage email={email} signInName={staffId} />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
    </StaffShell>
  );
}

/** Superadmin console. Every screen's data is checked again on the server. */
export function AdminPage() {
  return (
    <StaffGate workspace="admin">
      {({ session, staff, staffId }) => (
        <Console staff={staff} staffId={staffId} email={session.user.email ?? ''} />
      )}
    </StaffGate>
  );
}
