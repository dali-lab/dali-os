import { test, expect } from './fixtures';
import { expectTextStaysPut } from './mobile.helpers';

test.describe('side-by-side layouts wait for enough room beside the sidebar', () => {
  test.beforeEach(({ loginAs }) => loginAs({ daliEmail: 'admin@dali.dartmouth.edu' }));

  test('the booking link preview shows only when it fits', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 850 });
    await page.goto('/calendar/booking-links/new');
    const preview = page.getByRole('complementary', { name: 'Preview' });
    await expect(page.getByRole('heading', { name: 'New booking link' })).toBeVisible();
    await expect(preview).toBeHidden();

    await page.setViewportSize({ width: 1280, height: 850 });
    await expectTextStaysPut(preview, 'preview at 1280');
  });

  test('the featured journey stacks its module list until there is room', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 850 });
    await page.goto('/journeys/pm');
    const card = page.getByRole('article').filter({ hasText: 'Recommended for new members' });
    const title = card.getByRole('heading').first();
    const list = card.getByRole('list');
    await expectTextStaysPut(card, 'featured journey at 1024');
    expect((await list.boundingBox())!.y).toBeGreaterThan((await title.boundingBox())!.y + 60);

    await page.setViewportSize({ width: 1600, height: 850 });
    await expectTextStaysPut(card, 'featured journey at 1600');
    expect((await list.boundingBox())!.x).toBeGreaterThan((await title.boundingBox())!.x + 200);
  });
});
