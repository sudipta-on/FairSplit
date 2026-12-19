import { expect, test, type Page } from '@playwright/test';

/** A fake supabase-js session in localStorage; the network sign-out call is intercepted. */
async function seedSession(page: Page, idleMs: number, remember = false) {
  const ref = new URL(
    process.env.VITE_SUPABASE_URL ?? 'https://whklrgspjvskdxmzfono.supabase.co',
  ).hostname.split('.')[0];
  await page.route('**/auth/v1/logout**', (route) => route.fulfill({ status: 204 }));
  await page.addInitScript(
    ([key, idle, remember]) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      const exp = Math.floor(Date.now() / 1000) + 3600;
      localStorage.setItem(
        key,
        JSON.stringify({
          access_token: 'x.y.z',
          refresh_token: 'r',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: exp,
          user: {
            id: 'u',
            email: 'admin314@staff.fairsplit.internal',
            aud: 'authenticated',
            app_metadata: {},
            user_metadata: {},
          },
        }),
      );
      localStorage.setItem('fairsplit-staff-activity', String(Date.now() - idle));
      if (remember) localStorage.setItem('fairsplit-remember-device', '1');
    },
    [`sb-${ref ?? ''}-auth-token`, idleMs, remember] as const,
  );
}

test('a signed-in visitor on the home page goes back to the dashboard instead of signing in again', async ({
  page,
}) => {
  await seedSession(page, 0);
  await page.goto('/');
  await expect(page.getByRole('banner').getByRole('button', { name: 'Go to dashboard' })).toBeVisible();
  await page.goto('/?signin=staff');
  await expect(page.getByText("You're signed in")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue to your dashboard' })).toBeVisible();
});

test('after 5 idle minutes a 1-minute countdown appears, and "Stay signed in" keeps the session', async ({
  page,
}) => {
  await seedSession(page, 5 * 60_000 + 2_000);
  await page.goto('/');
  const warning = page.getByRole('alertdialog', { name: 'Still there?' });
  await expect(warning).toBeVisible();
  await expect(warning).toContainText(/signed out in \d+ seconds/);
  await warning.getByRole('button', { name: 'Stay signed in' }).click();
  await expect(warning).toBeHidden();
  await expect(page.getByRole('banner').getByRole('button', { name: 'Go to dashboard' })).toBeVisible();
});

test('a session idle for more than 6 minutes is signed out when the page opens', async ({ page }) => {
  await seedSession(page, 7 * 60_000);
  await page.goto('/');
  await expect(page.getByText('Signed out after 6 minutes of inactivity')).toBeVisible();
  await expect(page.getByRole('banner').getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
});

test('"Remember me" skips the inactivity sign-out', async ({ page }) => {
  await seedSession(page, 7 * 60_000, true);
  await page.goto('/');
  await expect(page.getByRole('banner').getByRole('button', { name: 'Go to dashboard' })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.getByRole('alertdialog', { name: 'Still there?' })).toHaveCount(0);
  await expect(page.getByText('Signed out after 6 minutes of inactivity')).toHaveCount(0);
});
