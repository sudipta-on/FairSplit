# FairSplit

Mobile-first group expense management for students sharing flats and hostels.

- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Design system: [docs/DESIGN.md](docs/DESIGN.md)

## Getting started

Requires Node 22+.

```bash
npm install
cp .env.example .env.local   # then fill in VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY
npm run dev                  # http://localhost:5173 (gallery at /dev/gallery, app frame at /dev/shell)
```

## Scripts

| Command                                       | What it does                                                                                                     |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                 | Dev server                                                                                                       |
| `npm run build`                               | Typecheck + production build                                                                                     |
| `npm run typecheck` / `lint` / `format:check` | Static checks                                                                                                    |
| `npm test`                                    | Unit and component tests (Vitest)                                                                                |
| `npm run test:e2e`                            | Browser tests: accessibility, fonts, navigation (Playwright; first run `npx playwright install chromium webkit`) |
| `npm run scan:bundle`                         | Fails if a server secret appears in `dist/`                                                                      |
| `npm run email:preview`                       | Writes every email template to `email-previews/` (gitignored) to check by eye                                    |

## Environment

Only `VITE_*` variables reach the browser. Never put service-role keys or other secrets in them. Sentry is enabled only when `VITE_SENTRY_DSN` is set at build time, and it's left out of the bundle otherwise.

## Project layout

| Folder                     | What's in it                                                                                    |
| -------------------------- | ----------------------------------------------------------------------------------------------- |
| `src/app`                  | Router, providers, theme, Sentry and other app-wide setup                                       |
| `src/components`           | Shared UI (`ui/`) and page frames (`layout/`)                                                   |
| `src/features`             | One folder per area: `groups`, `bills`, `admin`, `account`, `demo`, `home`, `legal`, `staff`, … |
| `src/services`             | Supabase client, sign-in and session helpers, visit counting                                    |
| `src/assets/avatars`       | Avatar images offered in Account → Profile (see the README there)                               |
| `supabase/migrations`      | Database schema, RLS and RPCs, in order                                                         |
| `supabase/functions`       | Edge Functions; `_shared` holds the money, split and settle-up engines the browser also uses    |
| `integrations/apps-script` | The Google Apps Script relay for email and Sheets backups                                       |
| `e2e`                      | Playwright browser tests                                                                        |
| `scripts`                  | Email previews and the bundle secret scan                                                       |
| `docs`                     | Architecture decisions and the design system                                                    |

Generated folders (`dist`, `coverage`, `test-results`, `playwright-report`, `email-previews`) are
gitignored and safe to delete.

## Security

- Every permission check runs in the database or an Edge Function. Routes hidden in the browser
  are only for tidiness.
- Server secrets (`SUPABASE_SERVICE_ROLE_KEY`, `APPS_SCRIPT_SECRET`, `IP_HASH_SALT`) live only in
  Supabase → Edge Functions → Secrets. The Apps Script reads its copy from Script Properties.
- Set `ALLOWED_ORIGINS` in the Edge Function secrets to the site's address before going live;
  without it the functions accept calls from any origin.
- Production builds ship without source maps.
