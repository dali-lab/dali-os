import { test, expect } from './fixtures';

test.describe('settings at the right end of the page', () => {
  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
  });

  test('calendar settings are the gear after the tabs and a row in the page menu', async ({ page }) => {
    await page.goto('/calendar');
    await expect(page.getByRole('link', { name: 'Calendar settings' })).toBeVisible();
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Calendar settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Calendar settings' })).toBeVisible();
  });

  test('listserv settings open in place, only on the Listserv tab, and the tab goes back', async ({ page }) => {
    const gear = page.getByRole('link', { name: 'Listserv settings' });
    await page.goto('/core/communications/announcements');
    await expect(page.getByRole('link', { name: 'Listserv', exact: true })).toBeVisible();
    await expect(gear).toHaveCount(0);
    await page.getByRole('link', { name: 'Listserv', exact: true }).click();
    await gear.click();
    await expect(page.getByRole('region', { name: 'Listserv settings' })).toBeVisible();
    await expect(gear).toHaveAttribute('aria-current', 'page');
    await page.getByRole('link', { name: 'Listserv', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Listserv settings' })).toHaveCount(0);
  });
});
