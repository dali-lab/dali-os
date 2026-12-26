import { test, expect } from './fixtures';

// /hiring is My work: the viewer's reviews, interviews and live delibs mirror.

test.describe('hiring my work', () => {
  test('a reviewer lands on their review queue', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: 'reviewer1@dali.dartmouth.edu' });
    await page.goto('/hiring');
    await expect(page.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
    await expect(page.getByText(/^Not started$|assigned applications yet/).first()).toBeVisible({ timeout: 10_000 });
  });

  test('old Reviews URL redirects into My work', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: 'reviewer1@dali.dartmouth.edu' });
    await page.goto('/hiring/reviewer');
    await expect(page).toHaveURL(/\/hiring\?.*view=reviews/);
  });

  test('non-hiring member is bounced home', async ({ page, loginAs }) => {
    // Seeded portal students have no hiring roles at all.
    await loginAs({ netId: 'f007al1' });
    await page.goto('/hiring');
    await expect(page).not.toHaveURL(/\/hiring/);
  });
});
