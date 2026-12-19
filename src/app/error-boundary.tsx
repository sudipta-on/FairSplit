import { Component, type ErrorInfo, type ReactNode } from 'react';
import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { RotateCw } from 'lucide-react';
import { Button, buttonClasses } from '@/components/ui/Button';
import { reportError } from './sentry';

function ErrorScreen({ title, message, action }: { title: string; message: string; action: ReactNode }) {
  return (
    <div role="alert" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6">
      <h1 className="font-display text-headline font-semibold">{title}</h1>
      <p className="text-ink-muted mt-2">{message}</p>
      <div className="mt-6 flex gap-3">{action}</div>
    </div>
  );
}

const reload = () => {
  window.location.reload();
};

/** Last-resort boundary around the whole app (errors outside the router). */
export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    reportError(error, { componentStack: info.componentStack });
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <ErrorScreen
        title="Something broke on this screen"
        message="Your data is safe — nothing was saved halfway. Reload to try again."
        action={
          <Button onClick={reload} leadingIcon={<RotateCw className="size-4" aria-hidden="true" />}>
            Reload
          </Button>
        }
      />
    );
  }
}

/** The "not found" screen. Also shown at private addresses to visitors who may not see them. */
export function NotFoundScreen() {
  return (
    <ErrorScreen
      title="This page doesn't exist"
      message="The link may be old or mistyped."
      action={
        <Link to="/" className={buttonClasses()}>
          Go to the home page
        </Link>
      }
    />
  );
}

/** Router-level error element: 404s and errors thrown while rendering a route. */
export function RouteErrorPage() {
  const error = useRouteError();

  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundScreen />;

  reportError(error);
  return (
    <ErrorScreen
      title="Something broke on this screen"
      message="Your data is safe — nothing was saved halfway. Reload to try again."
      action={
        <Button onClick={reload} leadingIcon={<RotateCw className="size-4" aria-hidden="true" />}>
          Reload
        </Button>
      }
    />
  );
}
