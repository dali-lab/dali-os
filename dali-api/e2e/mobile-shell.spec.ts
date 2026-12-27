import { devices, type Browser, type Locator, type Page } from '@playwright/test';
import { test, expect, dismissFirstRunPrompts } from './fixtures';
import { assertNoHorizontalOverflow } from './helpers';
import { computedFontSizePx, expectInViewport, expectTouchTarget } from './mobile.helpers';

const ADMIN = 'admin@dali.dartmouth.edu';

async function desktopPage(browser: Browser, baseURL: string | undefined, daliEmail?: string): Promise<Page> {
  const ctx = await browser.newContext({ ...devices['Desktop Chrome'], baseURL });
  await dismissFirstRunPrompts(ctx, baseURL);
  const page = await ctx.newPage();
  if (daliEmail) {
    await page.goto(`/dev-login-as?daliEmail=${encodeURIComponent(daliEmail)}`, { waitUntil: 'domcontentloaded' });
  }
  return page;
}

async function untilShown(press: () => Promise<void>, shown: Locator) {
  await expect(async () => {
    if (!(await shown.isVisible())) await press();
    await expect(shown).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
}

async function openPalette(page: Page, press: () => Promise<void>) {
  const input = page.getByRole('textbox', { name: 'Search and commands' });
  await untilShown(press, input);
  return input;
}

test.describe('shell on a phone @mobile', () => {
  test.setTimeout(120_000);

  test('text fields are at least 16px on touch and keep their size on desktop', async ({ page, browser, baseURL }) => {
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    const email = page.locator('input.os-input--field').first();
    await expect(email).toBeVisible({ timeout: 60_000 });
    expect(await computedFontSizePx(email)).toBeGreaterThanOrEqual(16);

    const desktop = await desktopPage(browser, baseURL);
    try {
      await desktop.goto('/login', { waitUntil: 'domcontentloaded' });
      const desktopEmail = desktop.locator('input.os-input--field').first();
      await expect(desktopEmail).toBeVisible({ timeout: 60_000 });
      expect(await computedFontSizePx(desktopEmail)).toBeLessThan(16);
    } finally {
      await desktop.context().close();
    }
  });

  test('the command palette field does not trigger iOS zoom, and stays small on desktop', async ({ page, loginAs, browser, baseURL }) => {
    await loginAs({ daliEmail: ADMIN });
    await page.goto('/notifications', { waitUntil: 'domcontentloaded' });
    const bar = page.locator('div.fixed.top-0.md\\:hidden');
    const input = await openPalette(page, () => bar.getByRole('button', { name: 'Search', exact: true }).click());
    expect(await computedFontSizePx(input)).toBeGreaterThanOrEqual(16);

    const desktop = await desktopPage(browser, baseURL, ADMIN);
    try {
      await desktop.goto('/notifications', { waitUntil: 'domcontentloaded' });
      await expect(desktop.locator('aside').getByRole('button', { name: 'Search', exact: true }).first()).toBeVisible({ timeout: 60_000 });
      const desktopInput = await openPalette(desktop, () =>
        desktop.locator('aside').getByRole('button', { name: 'Search', exact: true }).first().click(),
      );
      expect(await computedFontSizePx(desktopInput)).toBeLessThan(16);
    } finally {
      await desktop.context().close();
    }
  });

  test('top bar buttons are 40px targets and feedback lives in the bar, not over the page', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    await page.goto('/notifications', { waitUntil: 'domcontentloaded' });
    const bar = page.locator('div.fixed.top-0.md\\:hidden');
    const menu = bar.getByRole('button', { name: 'Open navigation menu' });
    await expect(menu).toBeVisible({ timeout: 60_000 });
    for (const button of [
      menu,
      bar.getByRole('button', { name: 'Search', exact: true }),
      bar.getByRole('button', { name: /^My tasks/ }),
      bar.getByRole('button', { name: 'Feedback' }),
      bar.getByRole('button', { name: /^Account: / }),
    ]) {
      await expectTouchTarget(button);
      await expectInViewport(page, button);
    }
    await expect(page.getByRole('button', { name: 'Feedback' })).toHaveCount(1);
    await expect(page.locator('div.fixed.bottom-4').filter({ has: page.locator('button[aria-label="Feedback"]') })).toBeHidden();

    await untilShown(() => bar.getByRole('button', { name: 'Feedback' }).tap(), page.getByRole('menuitem', { name: 'Send feedback' }));
  });

  test('the top bar avatar opens the account menu, the same one the sidebar has', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    await page.goto('/notifications', { waitUntil: 'domcontentloaded' });
    const bar = page.locator('div.fixed.top-0.md\\:hidden');
    const account = bar.getByRole('button', { name: /^Account: / });
    await expect(account).toBeVisible({ timeout: 60_000 });
    await expect(bar.getByRole('link', { name: 'Profile' })).toHaveCount(0);
    await untilShown(() => account.tap(), page.getByRole('menuitem', { name: 'Log out' }));
    for (const name of ['Profile', 'Settings', 'Help']) {
      await expectInViewport(page, page.getByRole('menuitem', { name }));
    }
    await page.getByRole('menuitem', { name: 'Settings' }).tap();
    await expect(page).toHaveURL(/\/settings/);
  });

  test('the page bar keeps More actions on screen and offers favorites in it', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    await page.goto('/projects/project-dali-os', { waitUntil: 'domcontentloaded' });
    const more = page.getByRole('button', { name: 'More actions' }).filter({ visible: true }).first();
    await expect(more).toBeVisible({ timeout: 60_000 });
    await expectInViewport(page, more);
    await expectTouchTarget(more);
    await untilShown(() => more.tap(), page.getByRole('menuitem', { name: 'Copy link' }));
    await expect(page.getByRole('menuitem', { name: /favorites$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /this page (to|from) favorites$/ })).toBeHidden();
  });

  test('notification settings fit the screen with every channel reachable', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    await page.goto('/settings/notifications', { waitUntil: 'domcontentloaded' });
    const slack = page.getByRole('checkbox', { name: /Slack DM$/ }).first();
    await expect(slack).toBeAttached({ timeout: 60_000 });
    for (const name of [/in-app$/, /desktop$/, /Slack DM$/]) {
      await expectInViewport(page, page.getByRole('checkbox', { name }).first().locator('xpath=ancestor::label[1]'));
    }
    await expectInViewport(page, page.getByRole('button', { name: / email$/ }).first());
    await assertNoHorizontalOverflow(page);
  });
});

test.describe('partner portal on a phone @mobile', () => {
  test.setTimeout(120_000);

  test('the notifications bell is in the mobile top bar and opens the drawer', async ({ page, loginAs }) => {
    await loginAs({ personalEmail: 'partner.tuck@example.com' });
    await page.goto('/partner', { waitUntil: 'domcontentloaded' });
    const bell = page.getByRole('button', { name: /^Notifications, / }).filter({ visible: true });
    await expect(bell).toHaveCount(1, { timeout: 60_000 });
    await expectInViewport(page, bell);
    await expectTouchTarget(bell);
    await untilShown(() => bell.tap(), page.getByRole('dialog').getByRole('heading', { name: /^Notifications/ }));
  });
});
