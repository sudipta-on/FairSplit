import { QueryClient } from '@tanstack/react-query';

/**
 * Financial data rules (architecture §8.3): mutations never queue offline and never retry
 * automatically — a retry must be a deliberate user action carrying the same idempotency key.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 24 * 60 * 60 * 1000,
        retry: 2,
        refetchOnWindowFocus: true,
      },
      mutations: {
        networkMode: 'online',
        retry: 0,
      },
    },
  });
}
