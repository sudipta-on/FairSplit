import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function openSignIn(page: Page) {
  await page.goto('/');
  await page.getByRole('banner').getByRole('button', { name: 'Sign in', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign in' });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function expectNoSeriousA11yIssues(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

test('landing tells the worked example with amounts from the allocation engine', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Someone always pays first.' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: '₹1,277.90, four friends, one cold coffee.' }),
  ).toBeAttached();
  // ₹1,097.90 between three people: two get the spare paise.
  const shares = page.locator('dl').first();
  await expect(shares).toContainText('Rohan₹180.00');
  await expect(shares).toContainText('Ananya₹365.97');
  await expect(shares).toContainText('Kabir₹365.97');
  await expect(shares).toContainText('Meera₹365.96');
  await expect(page.locator('dl').nth(1)).toContainText('₹911.93');
  // The 3D scene mounts (headless browsers here have software WebGL).
  await expect(page.locator('canvas')).toBeAttached({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

for (const theme of ['light', 'dark'] as const) {
  test(`landing, sign-in and demo have no serious accessibility violations (${theme})`, async ({ page }) => {
    await page.addInitScript((value) => {
      localStorage.setItem('fairsplit-theme', JSON.stringify({ state: { preference: value }, version: 0 }));
    }, theme);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoSeriousA11yIssues(page);
    await page.getByRole('banner').getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoSeriousA11yIssues(page);
    await page.goto('/demo');
    await expect(page.getByRole('heading', { level: 1, name: 'Koramangala flat' })).toBeVisible();
    await expectNoSeriousA11yIssues(page);
  });
}

test('member sign-in takes a username and MPIN, can switch to a password, and offers Remember me', async ({
  page,
}) => {
  const dialog = await openSignIn(page);
  await expect(dialog).toContainText('Use the username and MPIN your moderator gave you.');
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog.getByText('Enter your username.')).toBeVisible();
  await expect(dialog.getByText('Enter your 6-digit MPIN.')).toBeVisible();
  // The MPIN field keeps digits only, at most six.
  const mpin = dialog.getByLabel('MPIN', { exact: true });
  await mpin.fill('12ab345678');
  await expect(mpin).toHaveValue('123456');

  await dialog.getByRole('button', { name: 'Use a password instead' }).click();
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog.getByText('Enter your email address or username.')).toBeVisible();
  await expect(dialog.getByText('Enter your password.')).toBeVisible();
  await dialog.getByLabel('Email or username').fill('not-an@email');
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog.getByText('Enter your email address or username.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Use username and MPIN instead' })).toBeVisible();

  const remember = dialog.getByRole('switch', { name: 'Remember me' });
  await expect(remember).toHaveAttribute('aria-checked', 'false');
  await remember.click();
  await expect(remember).toHaveAttribute('aria-checked', 'true');
});

test('Remember me fills in the username this browser remembered, and "Not you?" forgets it', async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem(
        'fairsplit-remembered-login',
        JSON.stringify({ kind: 'member', username: 'ravi', method: 'pin' }),
      );
      sessionStorage.setItem('seeded', '1');
    }
  });
  const dialog = await openSignIn(page);
  await expect(dialog).toContainText('Welcome back');
  await expect(dialog.getByLabel('Username')).toHaveValue('ravi');
  await expect(dialog.getByRole('switch', { name: 'Remember me' })).toHaveAttribute('aria-checked', 'true');
  await dialog.getByRole('button', { name: 'Not you?' }).click();
  await expect(dialog.getByLabel('Username')).toHaveValue('');
  await expect(dialog).not.toContainText('Welcome back');
  expect(await page.evaluate(() => localStorage.getItem('fairsplit-remembered-login'))).toBeNull();
});

test('moderator sign-in asks for both fields and never mentions an admin', async ({ page }) => {
  const dialog = await openSignIn(page);
  await expect(dialog.getByText('Moderator or admin')).toHaveCount(0);
  await dialog.getByText('Moderator', { exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toContainText('email address or username');
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog.getByText('Enter your email address or username.')).toBeVisible();
  await expect(dialog.getByText('Enter your password.')).toBeVisible();
  // Show/hide works and the security notes are visible.
  const password = dialog.getByLabel('Password', { exact: true });
  await password.fill('secret-value');
  await expect(password).toHaveAttribute('type', 'password');
  await dialog.getByRole('button', { name: 'Show password' }).click();
  await expect(password).toHaveAttribute('type', 'text');
  await expect(dialog).toContainText('Repeated wrong attempts are slowed down');
  await expect(dialog).not.toContainText(/admin/i);
});

test('group request form needs name, email and group name; the message is optional', async ({ page }) => {
  const dialog = await openSignIn(page);
  await dialog.getByRole('button', { name: 'Request a group' }).click();
  const request = page.getByRole('dialog', { name: 'Request a new group' });
  await expect(request).toBeVisible();
  await expect(request.getByLabel('How many people?')).toHaveCount(0);
  await request.getByRole('button', { name: 'Send request' }).click();
  for (const message of ['Enter your name.', 'Enter a valid email address.', 'Give the group a name.']) {
    await expect(request.getByText(message)).toBeVisible();
  }
  const message = request.getByLabel(/Message for the reviewer/);
  await expect(message).toBeVisible();
  await message.fill('Four of us share a flat.');
  await expect(request).toContainText('976 left');
  await request.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible();
});

test('the closing call to action opens sign-in and the request form', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Request a new group' }).click();
  await expect(page.getByRole('dialog', { name: 'Request a new group' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Sign in to your group' }).click();
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible();
});

test('sample group works like a moderator workspace: dashboard, expenses, members and payments', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('link', { name: 'Explore a sample group' }).click();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByText("You're viewing a sample group. Nothing here is saved.")).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Koramangala flat' })).toBeVisible();
  await expect(page.getByText('Spent this month')).toBeVisible();
  await expect(page.getByRole('heading', { name: "This month's expenses" })).toBeVisible();
  // Only the four workspace sections: no history, account or group settings.
  const nav = page.getByRole('navigation').filter({ visible: true }).first();
  for (const name of ['Dashboard', 'Expenses', 'Members', 'Payments'])
    await expect(nav.getByRole('link', { name })).toBeVisible();
  await expect(page.getByRole('link', { name: /History|Settings|Account/ })).toHaveCount(0);

  // Add an expense: ₹100 between three is 33.34, 33.33, 33.33.
  await page.getByRole('button', { name: 'Add expense' }).filter({ visible: true }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Add expense' });
  await sheet.getByLabel('What was it for?').fill('Milk');
  await sheet.getByLabel('Amount').fill('12,34');
  await expect(sheet.getByText('Enter an amount like 1,277.90.')).toBeVisible();
  await sheet.getByLabel('Amount').fill('100');
  await sheet.locator('label', { hasText: 'Flatmate 2' }).click();
  await expect(sheet.getByRole('checkbox', { name: 'Flatmate 2' })).not.toBeChecked();
  const shares = sheet.getByRole('definition').locator('..').locator('..');
  await expect(shares).toContainText('Flatmate 1₹33.34');
  await expect(shares).toContainText('Flatmate 3₹33.33');
  await expect(shares).toContainText('You₹33.33');
  await sheet.getByRole('button', { name: 'Add expense' }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole('link', { name: 'Expenses' }).filter({ visible: true }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Expenses' })).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Milk');

  await page.getByRole('link', { name: 'Members' }).filter({ visible: true }).first().click();
  await page.getByRole('button', { name: 'Add member' }).click();
  const memberSheet = page.getByRole('dialog', { name: 'Add member' });
  await memberSheet.getByLabel('Name').fill('Flatmate 1');
  await memberSheet.getByRole('button', { name: 'Add member' }).click();
  await expect(memberSheet.getByText('Someone in the group already has that name.')).toBeVisible();
  await memberSheet.getByLabel('Name').fill('Flatmate 4');
  await memberSheet.getByRole('button', { name: 'Add member' }).click();
  await expect(page.getByRole('main')).toContainText('Flatmate 4');

  await page.getByRole('link', { name: 'Payments' }).filter({ visible: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Settle up' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recorded payments' })).toBeVisible();
  const first = page.getByRole('button', { name: /^Record payment from/ }).first();
  const before = await page.getByRole('button', { name: /^Record payment from/ }).count();
  await first.click();
  await expect(page.getByRole('button', { name: /^Void payment from/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Record payment from/ })).toHaveCount(before - 1);
  await page.getByRole('button', { name: /^Void payment from/ }).click();
  await expect(page.getByRole('button', { name: /^Record payment from/ })).toHaveCount(before);
});

test('the old settle link in the sample group goes to payments', async ({ page }) => {
  await page.goto('/demo/settle');
  await expect(page).toHaveURL(/\/demo\/payments$/);
  await expect(page.getByRole('main')).toContainText('Flatmate 3 pays you₹479.59');
});

test('sample bills follow local changes and Pay now explains instead of paying', async ({ page }) => {
  await page.goto('/demo/members');
  await page.getByRole('button', { name: 'View bill for Flatmate 3' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('article', { name: /Statement for Flatmate 3/ })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Download PNG' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Share image' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Copy text' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Pay now' }).click();
  await expect(page.getByText('Sample bill', { exact: true })).toBeVisible();

  // You paid for the groceries, so the group owes you: Pay now says so in a floating alert.
  await sheet.getByRole('button', { name: 'Next person' }).click();
  await expect(sheet.getByRole('article', { name: /Statement for You/ })).toBeVisible();
  await sheet.getByRole('button', { name: 'Pay now' }).click();
  await expect(page.getByText(/^You get ₹[\d,.]+ back$/)).toBeVisible();
  await page.keyboard.press('Escape');

  // Record Flatmate 3's payment: their bill lists it and there's nothing left to pay.
  await page.getByRole('link', { name: 'Payments' }).filter({ visible: true }).click();
  await page.getByRole('button', { name: 'Record payment from Flatmate 3 to you' }).click();
  await page.getByRole('link', { name: 'Members' }).filter({ visible: true }).click();
  await page.getByRole('button', { name: 'View bill for Flatmate 3' }).click();
  await expect(sheet.getByRole('region', { name: 'Payments recorded this month' })).toContainText('To You');
  await sheet.getByRole('button', { name: 'Pay now' }).click();
  await expect(page.getByText('Nothing to pay', { exact: true })).toBeVisible();
});

test('the admin console looks like any missing page to visitors who are not signed in', async ({ page }) => {
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: "This page doesn't exist" })).toBeVisible();
  await expect(page.getByText(/sign in/i)).toHaveCount(0);
});

test('the landing footer has links, legal pages and the theme choice', async ({ page }) => {
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('link', { name: 'Explore a sample group' })).toBeVisible();
  await footer.getByRole('button', { name: 'Request a group' }).click();
  await expect(page.getByRole('dialog', { name: 'Request a new group' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  const theme = footer.getByRole('group', { name: 'Theme' });
  await theme.locator('label[title="Dark theme"]').click();
  await expect(theme.getByRole('radio', { name: 'Dark theme' })).toBeChecked();

  await footer.getByRole('link', { name: 'Privacy policy' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();
  await expect(page).toHaveTitle(/Privacy policy/);
  await page
    .getByRole('navigation', { name: 'Legal' })
    .getByRole('link', { name: 'Terms and conditions' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Terms and conditions' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Legal' }).getByRole('link', { name: 'Sitemap' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sitemap' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Sample group/ })).toBeVisible();
});

for (const path of ['/privacy', '/terms', '/sitemap']) {
  test(`${path} has no serious accessibility violations`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoSeriousA11yIssues(page);
  });
}

test('member workspace requires sign-in', async ({ page }) => {
  await page.goto('/me');
  await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to sign in' }).click();
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toContainText('username and MPIN');
});

test('moderator workspace also requires sign-in, and the theme toggle switches themes', async ({ page }) => {
  await page.goto('/moderator');
  await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();
  await expect(page.getByText('This page is for group moderators.')).toBeVisible();
  const theme = page.getByRole('group', { name: 'Theme' });
  await theme.locator('label[title="Dark theme"]').click();
  await expect(theme.getByRole('radio', { name: 'Dark theme' })).toBeChecked();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await theme.locator('label[title="Light theme"]').click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
});
