import { test, expect } from './fixtures';

// The task side panel saves each field as it changes. Status goes through the
// move endpoint, so a status picked in the panel has to survive a reload.

const PROJECT_ID = 'project-dali-os';

test.describe('Task panel save', () => {
  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
  });

  test('persists a status change made in the panel', async ({ page }) => {
    const taskTitle = `E2E panel save ${Date.now()}`;
    const created = await page.request.post(`/api/projects/${PROJECT_ID}/tasks`, {
      data: { title: taskTitle, status: 'Todo' },
    });
    expect(created.ok()).toBe(true);
    const { id } = (await created.json()) as { id: string };

    await page.goto(`/projects/${PROJECT_ID}?tab=progress&side=task:${id}`);
    const panel = page.locator('[data-panel-body="task"]');
    await expect(panel).toBeVisible();

    const moved = page.waitForResponse(
      (r) => r.url().endsWith(`/api/tasks/${id}/move`) && r.request().method() === 'POST',
    );
    await panel.getByRole('combobox', { name: 'Status' }).click();
    await page.getByRole('option', { name: 'In review' }).click();
    expect((await moved).ok()).toBe(true);

    await page.goto(`/projects/${PROJECT_ID}?tab=progress`);
    const card = page
      .locator('[data-testid="board-column"]')
      .filter({ hasText: 'In review' })
      .first()
      .locator('[data-testid="progress-card"]')
      .filter({ hasText: taskTitle });
    await expect(card).toBeVisible();

    await page.request.delete(`/api/tasks/${id}`);
  });

  test('the old ?task= link opens the same panel', async ({ page }) => {
    const taskTitle = `E2E alias ${Date.now()}`;
    const created = await page.request.post(`/api/projects/${PROJECT_ID}/tasks`, {
      data: { title: taskTitle, status: 'Todo' },
    });
    const { id } = (await created.json()) as { id: string };

    await page.goto(`/projects/${PROJECT_ID}?tab=board&task=${id}`);
    await expect(page.locator('[data-panel-body="task"]')).toBeVisible();
    await expect(page.locator('[data-panel-body="task"]').getByRole('textbox', { name: 'Title' })).toHaveValue(taskTitle);

    await page.request.delete(`/api/tasks/${id}`);
  });
});
