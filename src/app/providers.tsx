import { useState, type ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { Toaster } from '@/components/ui/Toast';
import { IdleSignOut } from '@/features/staff/IdleSignOut';
import { createQueryClient } from './query-client';

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      {/* Respect the OS "reduce motion" setting for every animation. */}
      <MotionConfig reducedMotion="user">
        {children}
        <Toaster />
        <IdleSignOut />
      </MotionConfig>
    </QueryClientProvider>
  );
}
