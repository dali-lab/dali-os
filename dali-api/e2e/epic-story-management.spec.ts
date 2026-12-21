import { test, expect } from './fixtures';
import type { Page, Response } from '@playwright/test';
import { setFeatureFlag } from './helpers';
import { PROJECT_ID, MEMBER_A, stamp, addMembers, removeMembers, cleanupTagged } from './projects.helpers';

const TAG = stamp();
const EPIC_ONE = `E2E plan epic one ${TAG}`;
const EPIC_TWO = `E2E plan epic two ${TAG}`;
const STORY = `E2E plan story ${TAG}`;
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

function posted(page: Page, path: RegExp): Promise<Response> {
  return page.waitForResponse((r) => path.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
}

async function openView(page: Page, view: 'timeline' | 'list') {
  await expect(async () => {
    await page.goto(`${PAGE}&view=${view}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'More to create' })).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 40_000 });
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-new-split] button');
    return !!el && Object.keys(el).some((k) => k.startsWith('__reactFiber'));
  });
}

function labelRow(page: Page, title: string) {
  return page.locator('[data-label]').filter({ has: page.getByRole('button', { name: title, exact: true }) });
}

async function rowMenu(page: Page, title: string) {
  const row = labelRow(page, title);
  await row.hover();
  await row.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeVisible();
}

async function labelOrder(page: Page): Promise<string[]> {
  return page.locator('[data-label]').evaluateAll((els) =>
    els.map((el) => el.querySelector('button:not([aria-label])')?.textContent?.trim() ?? ''),
  );
}

test.describe('Epic and story management (flag on)', () => {
  test.beforeEach(async ({ page, loginAs }) => {
    await page.addInitScript(() => window.localStorage.setItem('dali:desktop-banner:dismissed', '1'));
    await loginAs({ daliEmail: MEMBER_A.email });
  });

  test('a member plans epics and a story on the timeline, moves the story, archives it and undoes', async ({ page }) => {
    await openView(page, 'timeline');

    await page.getByRole('button', { name: 'More to create' }).click();
    await page.getByRole('menuitem', { name: /^Epic/ }).click();
    const epicName = page.getByRole('textbox', { name: 'New epic' });
    await expect(epicName).toBeFocused();

    let created = posted(page, new RegExp(`^/api/projects/${PROJECT_ID}/epics$`));
    await epicName.fill(EPIC_ONE);
    await epicName.press('Enter');
    expect((await created).ok()).toBe(true);
    await expect(labelRow(page, EPIC_ONE)).toBeVisible();

    const secondName = page.getByRole('textbox', { name: 'New epic' });
    await expect(secondName).toBeFocused();
    created = posted(page, new RegExp(`^/api/projects/${PROJECT_ID}/epics$`));
    await secondName.fill(EPIC_TWO);
    await secondName.press('Enter');
    expect((await created).ok()).toBe(true);
    await expect(labelRow(page, EPIC_TWO)).toBeVisible();
    await page.keyboard.press('Escape');

    const epicOne = labelRow(page, EPIC_ONE);
    await epicOne.hover();
    await epicOne.getByRole('button', { name: 'Add story' }).click();
    const storyName = page.getByRole('textbox', { name: 'New story' });
    const storyCreated = posted(page, /^\/api\/epics\/[^/]+\/stories$/);
    await storyName.fill(STORY);
    await storyName.press('Enter');
    expect((await storyCreated).ok()).toBe(true);
    await expect(labelRow(page, STORY)).toBeVisible();
    await page.keyboard.press('Escape');

    await rowMenu(page, EPIC_ONE);
    await page.getByRole('menuitem', { name: 'Add story' }).click();
    await expect(page.getByRole('textbox', { name: 'New story' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('textbox', { name: 'New story' })).toHaveCount(0);

    let order = await labelOrder(page);
    expect(order.indexOf(STORY)).toBe(order.indexOf(EPIC_ONE) + 1);

    await rowMenu(page, STORY);
    await page.getByRole('menuitem', { name: 'Move to epic' }).hover();
    await page.getByLabel('Find an epic').click();
    await page.keyboard.type(`two ${TAG}`);
    await expect(page.getByRole('menuitem', { name: EPIC_ONE })).toHaveCount(0);
    const moved = posted(page, /^\/api\/stories\/[^/]+$/);
    await page.getByRole('menuitem', { name: EPIC_TWO }).click();
    expect((await moved).ok()).toBe(true);

    const toggleTwo = page.getByRole('button', { name: new RegExp(`^(Expand|Collapse) ${EPIC_TWO}$`) });
    await expect(toggleTwo).toBeVisible();
    if ((await toggleTwo.getAttribute('aria-expanded')) === 'false') await toggleTwo.click();
    await expect(labelRow(page, STORY)).toBeVisible();
    await expect(async () => {
      order = await labelOrder(page);
      expect(order.indexOf(STORY)).toBe(order.indexOf(EPIC_TWO) + 1);
    }).toPass({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: `Expand ${EPIC_ONE}` })).toHaveCount(0);
    await expect(page.getByRole('button', { name: `Collapse ${EPIC_ONE}` })).toHaveCount(0);

    await rowMenu(page, STORY);
    const archived = posted(page, /^\/api\/stories\/[^/]+$/);
    await page.getByRole('menuitem', { name: 'Archive story' }).click();
    expect((await archived).ok()).toBe(true);
    await expect(labelRow(page, STORY)).toHaveCount(0);

    const restored = posted(page, /^\/api\/stories\/[^/]+$/);
    await page.getByRole('button', { name: 'Undo' }).click();
    expect((await restored).ok()).toBe(true);
    await expect(labelRow(page, STORY)).toBeVisible();
  });

  test('the Plan list shows the epics with the story under its epic', async ({ page }) => {
    await openView(page, 'list');
    await page.getByRole('button', { name: 'Display', exact: true }).click();
    await page.getByRole('radiogroup', { name: 'List mode' }).getByRole('radio', { name: 'Plan' }).click();
    await page.keyboard.press('Escape');

    const plan = page.locator('[data-list-mode="plan"]');
    await expect(plan).toBeVisible();
    const epicOne = plan.locator('tr[data-row="epic"]').filter({ hasText: EPIC_ONE });
    const epicTwo = plan.locator('tr[data-row="epic"]').filter({ hasText: EPIC_TWO });
    await expect(epicOne).toBeVisible();
    await expect(epicTwo).toBeVisible();
    await epicTwo.getByRole('button', { name: `Expand ${EPIC_TWO}` }).click();
    const story = plan.locator('tr[data-row="story"]').filter({ hasText: STORY });
    await expect(story).toBeVisible();

    const rows = await plan
      .locator('tr[data-row="epic"], tr[data-row="story"]')
      .evaluateAll((els) => els.map((el) => `${el.getAttribute('data-row')}:${el.textContent ?? ''}`));
    const storyAt = rows.findIndex((r) => r.startsWith('story:') && r.includes(STORY));
    const owner = rows.slice(0, storyAt).reverse().find((r) => r.startsWith('epic:'));
    expect(owner).toContain(EPIC_TWO);
    await expect(page.getByRole('button', { name: 'Display · Plan' })).toBeVisible();
  });
});
