import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { setFeatureFlag } from './helpers';
import { PROJECT_ID, MEMBER_A, stamp, todayKey, addMembers, removeMembers, cleanupTagged } from './projects.helpers';

const TAG = stamp();
const BLOCKER = `E2E blocker task ${TAG}`;
const WAITER = `E2E waiting task ${TAG}`;
const EPIC_FIRST = `E2E first epic ${TAG}`;
const EPIC_SECOND = `E2E second epic ${TAG}`;
const PAGE = `/projects/${PROJECT_ID}?tab=progress`;

let assignmentIds: string[] = [];

test.describe.configure({ mode: 'serial', timeout: 120_000 });

test.beforeAll(async () => {
  await setFeatureFlag('epic-story-management', true);
  assignmentIds = await addMembers([MEMBER_A.email]);
});

test.afterAll(async () => {
  await cleanupTagged(TAG);
  await removeMembers(assignmentIds);
  await setFeatureFlag('epic-story-management', false);
});

async function openView(page: Page, query: string) {
  await expect(async () => {
    await page.goto(`${PAGE}${query}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Filter' })).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 40_000 });
}

async function createTask(page: Page, title: string): Promise<string> {
  const res = await page.request.post(`/api/projects/${PROJECT_ID}/tasks`, { data: { title, status: 'Todo' } });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { id: string }).id;
}

async function createEpic(page: Page, title: string, startsAt: string, endsAt: string): Promise<string> {
  const res = await page.request.post(`/api/projects/${PROJECT_ID}/epics`, {
    data: { title, startsAt: `${startsAt}T00:00:00.000Z`, endsAt: `${endsAt}T00:00:00.000Z` },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { id: string }).id;
}

const card = (page: Page, title: string) =>
  page.locator('[data-testid="progress-card"]').filter({ has: page.getByText(title, { exact: true }) });

test.describe('Blocked work (flag on)', () => {
  test.beforeEach(async ({ page, loginAs }) => {
    await page.addInitScript(() => window.localStorage.setItem('dali:desktop-banner:dismissed', '1'));
    await loginAs({ daliEmail: MEMBER_A.email });
  });

  test('a dependency set in the task panel marks the card, filters, and clears when the blocker is done', async ({ page }) => {
    const blockerId = await createTask(page, BLOCKER);
    const waiterId = await createTask(page, WAITER);
    await openView(page, '');

    await card(page, WAITER).click();
    const panel = page.locator('[data-panel-body="task"]');
    await expect(panel).toBeVisible();
    const saved = page.waitForResponse(
      (r) => new RegExp(`/api/tasks/${waiterId}$`).test(new URL(r.url()).pathname) && r.request().method() === 'PATCH',
    );
    await panel.locator('button[aria-label="Blocked by"]').click();
    await page.getByRole('option', { name: BLOCKER }).click();
    expect((await saved).ok()).toBe(true);
    await page.keyboard.press('Escape');

    await expect(card(page, WAITER).locator('[data-blocked-mark]')).toHaveAttribute('aria-label', `Blocked by ${BLOCKER}`);
    await expect(card(page, BLOCKER).locator('[data-blocked-mark]')).toHaveCount(0);

    await page.getByRole('button', { name: 'Filter' }).click();
    await page.getByRole('group', { name: 'Filter by' }).getByRole('button', { name: 'Dependencies' }).click();
    await page.getByRole('option', { name: /^Blocked/ }).click();
    await page.keyboard.press('Escape');
    await expect(card(page, WAITER)).toBeVisible();
    await expect(card(page, BLOCKER)).toHaveCount(0);

    const done = await page.request.post(`/api/tasks/${blockerId}/move`, { data: { status: 'Done' } });
    expect(done.ok()).toBe(true);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-blocked-mark]').filter({ hasText: BLOCKER })).toHaveCount(0);
  });

  test('on the timeline a dependency arrow is grey until the dependent starts before the blocker ends', async ({ page }) => {
    const first = await createEpic(page, EPIC_FIRST, todayKey(-14), todayKey(-1));
    const second = await createEpic(page, EPIC_SECOND, todayKey(7), todayKey(21));
    const linked = await page.request.post(`/api/epics/${second}`, { data: { dependsOn: [first] } });
    expect(linked.ok()).toBe(true);

    await openView(page, '&view=timeline');
    const arrow = page.locator(`[data-arrow][data-blocker="${first}"][data-dependent="${second}"]`);
    await expect(arrow).toHaveAttribute('data-arrow', 'ok');

    const moved = await page.request.post(`/api/epics/${second}`, { data: { startsAt: `${todayKey(-7)}T00:00:00.000Z` } });
    expect(moved.ok()).toBe(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(arrow).toHaveAttribute('data-arrow', 'conflict');
  });
});
