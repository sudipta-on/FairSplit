import { createContext, useContext, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Receipt } from 'lucide-react';
import { currentMonth, fetchDashboard, groupKeys, shiftMonth, type GroupSummary } from './api';

export type WorkspaceBase = '/moderator' | '/me';

export interface GroupScope {
  base: WorkspaceBase;
  group: GroupSummary;
  /** All groups available in this workspace, for the group picker. */
  groups: GroupSummary[];
  /** What the page shows; the server decides what the caller may actually do. */
  isModerator: boolean;
  /** Path of a section of this group, e.g. groupPath('members'). */
  groupPath: (section?: string) => string;
}

const ScopeContext = createContext<GroupScope | null>(null);

export function GroupScopeProvider({ value, children }: { value: GroupScope; children: ReactNode }) {
  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
}

export function useGroupScope(): GroupScope {
  const scope = useContext(ScopeContext);
  if (!scope) throw new Error('useGroupScope must be used inside a group');
  return scope;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])-01$/;

/** The latest month the picker offers: next month, since an expense may be dated up to 31 days ahead. */
export const latestMonth = () => shiftMonth(currentMonth(), 1);

/** The month being viewed lives in the URL (?month=2026-11-01) so it survives reloads and links. */
export function useMonthParam(): [string, (month: string) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get('month');
  const month = raw !== null && MONTH.test(raw) && raw <= latestMonth() ? raw : currentMonth();
  const setMonth = (next: string) => {
    setParams(
      (prev) => {
        const copy = new URLSearchParams(prev);
        if (next === currentMonth()) copy.delete('month');
        else copy.set('month', next);
        return copy;
      },
      { replace: true },
    );
  };
  return [month, setMonth];
}

export function useDashboard(groupId: string, month: string) {
  return useQuery({
    queryKey: groupKeys.dashboard(groupId, month),
    queryFn: () => fetchDashboard(groupId, month),
    placeholderData: keepPreviousData,
  });
}

/** The mark beside an expense in lists and details. */
export function ExpenseIcon({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={
        'bg-accent-soft text-accent grid size-10 shrink-0 place-items-center rounded-[12px] [&_svg]:size-[18px] ' +
        (className ?? '')
      }
    >
      <Receipt />
    </span>
  );
}
