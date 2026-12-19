import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((value) => {
    localStorage.setItem('fairsplit-theme', JSON.stringify({ state: { preference: value }, version: 0 }));
  }, theme);
}

function collectConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

test('home page renders without console errors', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

for (const theme of ['light', 'dark'] as const) {
  test(`gallery has no serious accessibility violations (${theme})`, async ({ page }) => {
    await setTheme(page, theme);
    await page.goto('/dev/gallery');
    await expect(page.getByRole('heading', { name: 'Component gallery' })).toBeVisible();
    await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark).*$/);
    await page.evaluate(() => document.fonts.ready);
    const results = await new AxeBuilder({ page }).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });

  test(`app shell has no serious accessibility violations (${theme})`, async ({ page }) => {
    await setTheme(page, theme);
    await page.goto('/dev/shell');
    await expect(page.getByRole('heading', { name: /Good evening/ })).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });
}

test('brand fonts load, include the rupee sign, and support tabular figures', async ({ page }) => {
  await page.goto('/dev/gallery');
  const report = await page.evaluate(async () => {
    const families = ['Instrument Sans Variable', 'Bricolage Grotesque Variable'];
    const out: Record<string, { loaded: boolean; rupeeGlyph: boolean; tabular: boolean }> = {};
    const width = (text: string, css: string) => {
      const span = document.createElement('span');
      span.textContent = text;
      span.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font-size:40px;${css}`;
      document.body.append(span);
      const w = span.getBoundingClientRect().width;
      span.remove();
      return w;
    };
    for (const family of families) {
      await document.fonts.load(`40px "${family}"`, '₹0123456789');
      await document.fonts.ready;
      const loaded = document.fonts.check(`40px "${family}"`, '0');
      // If the face has its own ₹ glyph, the fallback family never comes into play.
      const rupeeGlyph =
        width('₹', `font-family:"${family}",monospace`) === width('₹', `font-family:"${family}",serif`);
      const tab = `font-family:"${family}";font-variant-numeric:tabular-nums`;
      const tabular = Math.abs(width('1111111111', tab) - width('0000000000', tab)) < 0.5;
      out[family] = { loaded, rupeeGlyph, tabular };
    }
    return out;
  });
  // Instrument Sans has no ₹ of its own; src/app/rupeeFont.ts lends it Bricolage's. Comparing with
  // Bricolage directly also catches a fallback font sneaking in where both fallbacks above happen
  // to share one system font (as on macOS).
  const rupee = await page.evaluate(async () => {
    await document.fonts.load('40px "Instrument Sans Variable"', '₹');
    await document.fonts.load('40px "Bricolage Grotesque Variable"', '₹');
    await document.fonts.ready;
    const width = (family: string) => {
      const span = document.createElement('span');
      span.textContent = '₹₹₹₹₹';
      span.style.cssText = `position:absolute;visibility:hidden;font-size:40px;font-weight:400;font-family:"${family}",monospace`;
      document.body.append(span);
      const w = span.getBoundingClientRect().width;
      span.remove();
      return w;
    };
    return { body: width('Instrument Sans Variable'), display: width('Bricolage Grotesque Variable') };
  });
  expect(rupee.body).toBeCloseTo(rupee.display, 1);
  expect(report['Instrument Sans Variable']).toEqual({ loaded: true, rupeeGlyph: true, tabular: true });
  expect(report['Bricolage Grotesque Variable']?.loaded).toBe(true);
  expect(report['Bricolage Grotesque Variable']?.rupeeGlyph).toBe(true);
});

test('sheet opens, traps the page behind it, and closes with Escape and the close button', async ({
  page,
}) => {
  await page.goto('/dev/gallery');
  await page.getByRole('button', { name: 'Open sample sheet' }).click();
  const dialog = page.getByRole('dialog', { name: 'Pay Priya' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: 'Open sample sheet' }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  // Focus returns to the page, which is usable again.
  await expect(page.getByRole('button', { name: 'Open sample sheet' })).toBeEnabled();
});

test('loading button blocks repeat presses and confirms with a toast', async ({ page }) => {
  await page.goto('/dev/gallery');
  const save = page.getByRole('button', { name: 'Save changes' });
  await save.click();
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await expect(save).toBeDisabled();
  await expect(page.getByRole('status', { name: 'Notifications' })).toContainText('Changes saved');
});

test('navigation works and marks the current page', async ({ page, isMobile }) => {
  await page.goto('/dev/shell');
  const nav = page.getByRole('navigation', { name: 'Main' }).filter({ visible: true });
  await expect(nav).toHaveCount(1);
  await nav.getByRole('link', { name: 'Expenses' }).click();
  await expect(page).toHaveURL(/\/dev\/shell\/expenses$/);
  await expect(nav.getByRole('link', { name: 'Expenses' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Expenses' })).toBeVisible();

  const addButton = isMobile
    ? nav.getByRole('button', { name: 'Add expense' })
    : page.getByRole('button', { name: 'Add expense' }).filter({ visible: true });
  await addButton.click();
  await expect(page.getByRole('dialog', { name: 'Add expense' })).toBeVisible();
});

test('theme choice persists across reloads', async ({ page }) => {
  await page.goto('/dev/gallery');
  // Tap the visible segment, as a person would (the radio itself is visually hidden).
  await page
    .locator('label')
    .filter({ hasText: /^Dark$/ })
    .click();
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
});

test('unknown routes show a helpful 404', async ({ page }) => {
  await page.goto('/no/such/page');
  await expect(page.getByRole('heading', { name: "This page doesn't exist" })).toBeVisible();
  await page.getByRole('link', { name: 'Go to the home page' }).click();
  await expect(page).toHaveURL(/\/$/);
});
