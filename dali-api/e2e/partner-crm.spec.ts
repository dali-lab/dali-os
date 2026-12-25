import { test, expect } from './fixtures';

// Core-side Partner CRM: board, modal, directory, org tabs, settings, and
// reports. Seeded data comes from prisma/seed.ts's "Partner applications"
// section — see there for the stable ids these tests rely on.

test.describe('partner CRM board (Core)', () => {
  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
  });

  test('renders six columns with the seeded cards', async ({ page }) => {
    await page.goto('/core/partners');
    await expect(page.getByText('New', { exact: true })).toBeVisible();
    await expect(page.getByText('Interview', { exact: true })).toBeVisible();
    await expect(page.getByText('Deciding', { exact: true })).toBeVisible();
    await expect(page.getByText('Accepted', { exact: true })).toBeVisible();
    await expect(page.getByText('Rejected', { exact: true })).toBeVisible();

    await expect(page.getByText('Interactive gallery kiosk')).toBeVisible();
    await expect(page.getByText('Alumni mentorship matching')).toBeVisible();
    await expect(page.getByText('Lab sensor dashboard')).toBeVisible();
  });

  test('clicking a card opens the modal with the title', async ({ page }) => {
    await page.goto('/core/partners');
    await page.getByText('Interactive gallery kiosk', { exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Interactive gallery kiosk' }),
    ).toBeVisible();
  });
});

test.describe('partner directory (Core)', () => {
  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
  });

  test('lists organizations and people in one directory', async ({ page }) => {
    await page.goto('/core/partners/directory');
    await expect(page.getByRole('heading', { name: 'Partners' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Tuck School of Business' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Hood Museum of Art' })).toBeVisible();
    // People are rows in the same list, not a separate view.
    await expect(page.getByText('Pat Tuck').first()).toBeVisible();
    await expect(page.getByText('Harper Hood').first()).toBeVisible();
  });
});

test.describe('partner org page tabs (Core)', () => {
  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
  });

  test('navigating tab URLs shows the matching section', async ({ page }) => {
    await page.goto('/core/partners/orgs/partner-tuck-school?tab=applications');
    await expect(page.getByText('Alumni mentorship matching')).toBeVisible();

    await page.goto('/core/partners/orgs/partner-tuck-school?tab=contacts');
    await expect(page.getByText('Pat Tuck').first()).toBeVisible();

    await page.goto('/core/partners/orgs/partner-tuck-school?tab=projects');
    await expect(page.getByText('Tuck Alumni Connect')).toBeVisible();
  });
});

test.describe('partner CRM settings (Core)', () => {
  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
  });

  test('saves the stale threshold from the Settings tab', async ({ page }) => {
    await page.goto('/core/partners/settings');
    const staleInput = page.locator('input[name="staleDays"]');
    const next = (await staleInput.inputValue()) === '21' ? '22' : '21';
    await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
    await staleInput.fill(next);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
    await page.reload();
    await expect(page.locator('input[name="staleDays"]')).toHaveValue(next);
  });

  test('opens settings from the tab at the end of the row, and an old link lands there', async ({ page }) => {
    await page.goto('/core/partners');
    await page.getByRole('navigation', { name: 'Settings', exact: true }).getByRole('link').click();
    await expect(page).toHaveURL(/\/core\/partners\/settings$/);
    await expect(page.getByRole('heading', { name: 'Maintenance prices' })).toBeVisible();

    await page.goto('/core/partners?settings=1');
    await expect(page).toHaveURL(/\/core\/partners\/settings$/);
  });
});

test.describe('partner application page (Core)', () => {
  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
  });

  test('renames an application from the page menu, and Delete asks first', async ({ page }) => {
    await page.goto('/core/partners');
    await page.getByText('Lab sensor dashboard', { exact: true }).click();
    await page.getByRole('link', { name: 'Open full page' }).click();
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText('Lab sensor dashboard');

    for (const name of ['Lab sensor wall', 'Lab sensor dashboard']) {
      await page.getByRole('button', { name: 'More actions' }).click();
      await page.getByRole('menuitem', { name: 'Rename' }).click();
      await page.getByRole('textbox', { name: 'Page name' }).fill(name);
      await page.keyboard.press('Enter');
      await expect(title).toHaveText(name);
    }

    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete application' }).click();
    await expect(page.getByText('Delete “Lab sensor dashboard”?')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(title).toBeVisible();
  });
});

test.describe('partner CRM reports (Core)', () => {
  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
  });

  test('renders every report panel', async ({ page }) => {
    await page.goto('/core/partners/reports');
    await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();
    for (const name of [
      'Funnel',
      'Where applications came from',
      'Time to decision',
      'Why applications were rejected',
      'New and returning partners',
      'Fees by organization',
    ]) {
      await expect(page.getByRole('heading', { name })).toBeVisible();
    }
  });

  test('switching the term re-renders without an error', async ({ page }) => {
    await page.goto('/core/partners/reports');
    await page.goto('/core/partners/reports?term=all');
    await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();
  });
});
