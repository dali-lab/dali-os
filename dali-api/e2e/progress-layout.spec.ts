import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { setFeatureFlag } from './helpers';
import { PROJECT_ID, MEMBER_A, ageTask, stamp, addMembers, removeMembers, cleanupTagged } from './projects.helpers';

const TAG = stamp();
const BLOCKER = `Glove test on the loop ${TAG}`;
const WAITER = `Queue reports until signal ${TAG}`;
const PAGE = `/projects/${PROJECT_ID}?tab=progress`;

let assignmentIds: string[] = [];

test.describe.configure({ timeout: 90_000 });

test.beforeAll(async () => {
  await setFeatureFlag('epic-story-management', true);
  await setFeatureFlag('progress-attention', true);
  assignmentIds = await addMembers([MEMBER_A.email]);
});

test.afterAll(async () => {
  await cleanupTagged(TAG);
  await removeMembers(assignmentIds);
  await setFeatureFlag('epic-story-management', false);
  await setFeatureFlag('progress-attention', false);
});

test.beforeEach(async ({ loginAs }) => {
  await loginAs({ daliEmail: MEMBER_A.email });
});

async function create(page: Page, kind: 'tasks' | 'epics', data: Record<string, unknown>): Promise<string> {
  const res = await page.request.post(`/api/projects/${PROJECT_ID}/${kind}`, { data });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { id: string }).id;
}

async function createEpic(page: Page): Promise<string> {
  const title = `Layout epic ${stamp()} ${TAG}`;
  const now = Date.now();
  await create(page, 'epics', {
    title,
    startsAt: new Date(now).toISOString(),
    endsAt: new Date(now + 7 * 86_400_000).toISOString(),
  });
  return title;
}

async function openView(page: Page, query: string) {
  await expect(async () => {
    await page.goto(`${PAGE}${query}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Filter' })).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 40_000 });
}

test('the task list has 44px rows, centered checkboxes and whole names beside a Blocked tag', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const blocker = await create(page, 'tasks', { title: BLOCKER, status: 'Todo' });
  const waiter = await create(page, 'tasks', { title: WAITER, status: 'Todo' });
  const linked = await page.request.patch(`/api/tasks/${waiter}`, { data: { dependsOn: [blocker] } });
  expect(linked.ok()).toBe(true);

  await openView(page, '&view=list&sprint=all');
  const row = page.locator('[data-view=list] tbody tr').filter({ has: page.getByRole('button', { name: WAITER, exact: true }) });
  const tag = row.locator('[data-blocked-mark]');
  await expect(tag).toBeVisible();
  await expect.poll(() => tag.innerText()).toBe('Blocked');

  const layout = await row.evaluate((tr) => {
    const mid = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.top + r.height / 2;
    };
    const name = tr.querySelector('td:nth-child(2) button')!;
    return {
      height: Math.round(tr.getBoundingClientRect().height),
      checkboxOff: Math.abs(mid(tr.querySelector('.dali-check')!) - mid(tr)),
      nameCut: name.scrollWidth > name.clientWidth,
    };
  });
  expect(layout.height).toBe(44);
  expect(layout.checkboxOff).toBeLessThanOrEqual(1);
  expect(layout.nameCut).toBe(false);

  await page.setViewportSize({ width: 1920, height: 1000 });
  await expect.poll(() => tag.innerText()).toContain('Blocked by Glove test');
  expect(await row.locator('td:nth-child(2) button').first().evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
});

test('the outline has 44px rows', async ({ page }) => {
  const title = await createEpic(page);
  await openView(page, '&view=outline');
  const row = page.locator('[data-view=outline] tbody tr').filter({ hasText: title });
  await expect(row).toBeVisible();
  expect(Math.round((await row.boundingBox())!.height)).toBe(44);
});

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`the timeline opens on this week and zooms around it (motion: ${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 1280, height: 800 });
    await createEpic(page);
    await openView(page, '&view=timeline');
    const scroller = page.locator('[data-timeline-scroll]');
    await expect(scroller).toBeVisible();
    const currentWeekInView = () =>
      scroller.evaluate((el) => {
        const view = el.getBoundingClientRect();
        const week = el.querySelector('[data-column][data-current]')!.getBoundingClientRect();
        const mid = week.left + week.width / 2;
        return mid > view.left && mid < view.right;
      });
    await page.waitForTimeout(500);
    expect(await currentWeekInView()).toBe(true);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.waitForTimeout(300);
    expect(await currentWeekInView()).toBe(true);
  });
}

test('on a phone every Needs a look button stays on the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const title = `Trim tiles outside the corridor ${TAG}`;
  await ageTask(await create(page, 'tasks', { title, status: 'InReview' }), 9);
  await openView(page, '');
  const rows = page.getByTestId('check-in-task').filter({ hasText: title });
  await expect(rows).toContainText('In review for 9 days with no change');
  const cut = await rows.getByRole('button').evaluateAll((buttons) =>
    buttons.filter((b) => b.getBoundingClientRect().right > window.innerWidth).map((b) => b.textContent),
  );
  await expect(rows.getByRole('button')).toHaveCount(2);
  expect(cut).toEqual([]);
});
