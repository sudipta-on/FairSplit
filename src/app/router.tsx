import { createBrowserRouter, type RouteObject } from 'react-router';
import { recordVisit } from '@/services/visits';
import { RouteErrorPage } from './error-boundary';

/** The component gallery ships only in development or when explicitly enabled (e.g. for e2e runs). */
export const galleryEnabled =
  import.meta.env.DEV || (import.meta.env.VITE_ENABLE_GALLERY as string | undefined) === 'true';

const devRoutes: RouteObject[] = galleryEnabled
  ? [
      {
        path: 'dev/gallery',
        lazy: async () => ({ Component: (await import('@/features/dev/GalleryPage')).GalleryPage }),
      },
      {
        path: 'dev/shell/*',
        lazy: async () => ({ Component: (await import('@/features/dev/ShellDemo')).ShellDemo }),
      },
    ]
  : [];

export const routes: RouteObject[] = [
  {
    path: '/',
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, lazy: async () => ({ Component: (await import('@/features/home/HomePage')).HomePage }) },
      {
        path: 'bill/:token',
        lazy: async () => ({
          Component: (await import('@/features/bills/PublicBillPage')).PublicBillPage,
        }),
      },
      {
        path: 'privacy',
        lazy: async () => ({ Component: (await import('@/features/legal/PrivacyPage')).PrivacyPage }),
      },
      {
        path: 'terms',
        lazy: async () => ({ Component: (await import('@/features/legal/TermsPage')).TermsPage }),
      },
      {
        path: 'sitemap',
        lazy: async () => ({ Component: (await import('@/features/legal/SitemapPage')).SitemapPage }),
      },
      {
        path: 'demo/*',
        lazy: async () => ({ Component: (await import('@/features/demo/DemoPage')).DemoPage }),
      },
      {
        path: 'admin/*',
        lazy: async () => ({ Component: (await import('@/features/admin/AdminPage')).AdminPage }),
      },
      {
        path: 'moderator/*',
        lazy: async () => ({ Component: (await import('@/features/groups/pages')).ModeratorPage }),
      },
      {
        path: 'me/*',
        lazy: async () => ({ Component: (await import('@/features/groups/pages')).MemberPage }),
      },
      ...devRoutes,
      {
        path: '*',
        loader: () => {
          // React Router's convention for HTTP-style errors is to throw a Response.
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw new Response('Not found', { status: 404 });
        },
      },
    ],
  },
];

export const router = createBrowserRouter(routes);

// Anonymous page counts for the admin dashboard (see services/visits.ts for what is and isn't sent).
recordVisit(router.state.location.pathname);
router.subscribe((state) => {
  recordVisit(state.location.pathname);
});
