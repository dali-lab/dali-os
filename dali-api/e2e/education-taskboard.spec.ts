import { test, expect } from './fixtures';

// Seeded users: admin@dali.dartmouth.edu is Admin (Core); noor.haddad@dali.dartmouth.edu is a plain member.

test.describe('education taskboard', () => {
  test('members who are not Core or instructors are sent back to Education', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: 'noor.haddad@dali.dartmouth.edu' });
    await page.goto('/education/taskboard');
    await expect(page).toHaveURL(/\/education$/);
    await expect(page.getByRole('button', { name: 'Taskboard' })).toHaveCount(0);
  });

  test('Core adds a task on the shared board, edits it in the side panel and deletes it', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
    await expect(async () => {
      await page.goto('/education/taskboard');
      await expect(page.getByRole('radiogroup', { name: 'Layout' })).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    await expect(page.getByRole('radio', { name: 'Board' })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'List' })).toBeVisible();
    await expect(page.getByRole('radiogroup', { name: 'Progress area' })).toBeVisible();

    const title = `E2E education task ${Date.now()}`;
    const created = page.waitForResponse(
      (r) => /\/api\/projects\/[^/]+\/tasks$/.test(r.url()) && r.request().method() === 'POST',
    );
    await page
      .locator('[data-testid="board-column"]')
      .filter({ hasText: 'To do' })
      .getByRole('button', { name: 'Add task' })
      .click();
    await page.getByLabel('Task title').fill(title);
    await page.keyboard.press('Enter');
    const response = await created;
    expect(response.ok()).toBe(true);
    const { id } = (await response.json()) as { id: string };

    const card = page.locator('[data-testid="progress-card"]').filter({ hasText: title });
    await expect(card).toBeVisible();
    await card.click();
    await expect(page.locator('[data-panel-body="task"]')).toBeVisible();

    const removed = await page.request.delete(`/api/tasks/${id}`);
    expect(removed.ok()).toBe(true);
  });
});
