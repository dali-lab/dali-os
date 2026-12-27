import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { resetCycleStatus } from './helpers';

const cycleId = 'cycle-fall-2026';
const baseURL = () => test.info().project.use.baseURL ?? 'http://localhost:3001';

// My work's review queue is the shared KanbanBoard: a column's name is a plain
// div inside the column shell, not a heading, so match the column by its
// test id and its text rather than by role.
const boardColumn = (page: Page, name: string) =>
  page.locator('[data-testid="board-column"]').filter({ hasText: name }).first();

/** Log in as hiring lead and advance the cycle to the given status. */
async function advanceCycleTo(browser: any, status: string) {
  const ctx = await browser.newContext({ baseURL: baseURL() });
  const page = await ctx.newPage();
  await page.goto(`/dev-login-as?daliEmail=jordan.taylor@dali.dartmouth.edu`);
  await page.waitForLoadState('networkidle');
  const resp = await page.request.post(`/api/hiring/cycles/${cycleId}/status`, {
    data: { newStatus: status },
  });
  expect(resp.ok()).toBeTruthy();
  await page.close();
  await ctx.close();
}

test.describe.serial('reviewer workflow', () => {
  test.describe('while cycle is Open', () => {
    test.beforeEach(async ({ loginAs }) => {
      await loginAs({ daliEmail: 'reviewer1@dali.dartmouth.edu' });
    });

    test('dashboard loads', async ({ page }) => {
      await page.goto('/hiring');
      await expect(page.getByRole('heading', { name: 'My work' })).toBeVisible();
      await expect(page.getByText(/^Not started$|assigned applications yet/).first()).toBeVisible({ timeout: 10_000 });
    });

  });

  test('advance cycle to UnderReview', async ({ browser }) => {
    await advanceCycleTo(browser, 'UnderReview');
  });

  test.describe('while cycle is UnderReview', () => {
    test.beforeEach(async ({ loginAs }) => {
      await loginAs({ daliEmail: 'reviewer1@dali.dartmouth.edu' });
    });

    test('dashboard shows review columns', async ({ page }) => {
      await page.goto('/hiring');
      await expect(page.getByRole('heading', { name: 'My work' })).toBeVisible();
      await expect(boardColumn(page, 'Not started')).toBeVisible({ timeout: 10_000 });
      await expect(boardColumn(page, 'Done')).toBeVisible();
    });

    test('shows assigned applicant reviews', async ({ page }) => {
      await page.goto('/hiring');
      await expect(page.getByText('Alice Johnson')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText('Diego Rivera')).toBeVisible();
    });

    test('review detail page shows scoring form', async ({ page }) => {
      // Get the review link href and navigate directly to avoid hydration
      // timing issues with client-side router click handling on CI.
      await page.goto('/hiring');
      const reviewLink = page.getByRole('link', { name: /View review|Continue review|Start review/i }).first();
      await reviewLink.waitFor({ state: 'visible', timeout: 15_000 });
      const href = await reviewLink.getAttribute('href');
      expect(href).toMatch(/\/hiring\/reviewer\/application\/.+/);
      await page.goto(href!);

      await expect(page.getByRole('heading', { name: 'Your review' })).toBeVisible({ timeout: 10_000 });

      const reopen = page.getByRole('button', { name: 'Unsubmit and edit' });
      const submit = page.getByRole('button', { name: 'Submit review' });
      await expect(reopen.or(submit)).toBeVisible();
      if (await reopen.isVisible()) {
        await expect(page.getByRole('definition').filter({ hasText: 'Strong hire' })).toBeVisible();
        await expect(page.getByRole('radiogroup')).toHaveCount(0);
        await reopen.click();
      }

      await expect(page.getByRole('radiogroup', { name: 'Technical Depth' })).toBeVisible();
      await expect(page.getByRole('radiogroup', { name: 'Problem Solving' })).toBeVisible();

      // Recommendation options
      await expect(page.getByRole('radio', { name: 'Strong hire', exact: true })).toBeVisible();
      await expect(page.getByRole('radio', { name: 'No hire', exact: true })).toBeVisible();

      // Collaborative notes sections on the review panel.
      await expect(page.getByRole('heading', { name: 'Feedback for the team' })).toBeVisible();
      await expect(page.getByRole('heading', { name: /Reason, if we say no/ })).toBeVisible();

      await submit.click();
      await expect(reopen).toBeVisible();
    });
  });

  test('teardown: revert cycle to Open', async () => {
    await resetCycleStatus(cycleId);
  });
});
