import { useQuery } from '@tanstack/react-query';
import { alertKeys, fetchAlerts } from '@/features/groups/api';

/** Keeps the alerts fresh while the app is open. Shared by the bell and the dashboard. */
export function useAlerts() {
  return useQuery({
    queryKey: alertKeys.mine,
    queryFn: fetchAlerts,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}
