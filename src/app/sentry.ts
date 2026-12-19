/**
 * Error reporting. Sentry is loaded lazily and only when VITE_SENTRY_DSN is set, so local
 * development and test runs send nothing and pay no bundle cost.
 */
import type * as SentryNamespace from '@sentry/react';

type SentryModule = typeof SentryNamespace;

let sentry: SentryModule | undefined;

export async function initSentry(): Promise<void> {
  const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
  if (dsn === undefined || dsn === '') return;
  const module = await import('@sentry/react');
  module.init({
    dsn,
    environment: (import.meta.env.VITE_APP_ENV as string | undefined) ?? import.meta.env.MODE,
    tracesSampleRate: 0.1,
    beforeSend(event) {
      // Never ship credentials or contact details, even by accident.
      if (event.request?.data !== undefined) delete event.request.data;
      if (event.user !== undefined) event.user = { id: event.user.id ?? '' };
      return event;
    },
  });
  sentry = module;
}

export function reportError(error: unknown, context?: Record<string, unknown>): void {
  if (sentry !== undefined) {
    sentry.captureException(error, context !== undefined ? { extra: context } : undefined);
  } else if (import.meta.env.DEV) {
    console.error(error, context);
  }
}
