import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { assertNoHorizontalOverflow } from './helpers';
import { expectInViewport, expectTouchTarget } from './mobile.helpers';

const ADMIN = 'admin@dali.dartmouth.edu';
const PROJECT = '/projects/project-dali-os';
const EMPTY_PROJECT = '/projects/project-hood-vr';

test.use({ timezoneId: 'UTC' });
test.setTimeout(120_000);

async function hydrated(locator: Locator) {
  await expect(locator).toBeVisible({ timeout: 90_000 });
  await expect
    .poll(() => locator.evaluate((el) => Object.keys(el).some((k) => k.startsWith('__reactProps'))), { timeout: 90_000 })
    .toBe(true);
}

async function openHub(page: Page, query = '', project = PROJECT) {
  await page.goto(`${project}${query}`, { waitUntil: 'domcontentloaded' });
  const tabs = page.getByRole('navigation', { name: 'Project sections' });
  await hydrated(tabs);
  return tabs;
}

async function pickView(page: Page, name: 'Board' | 'List' | 'Timeline') {
  const area = page
    .getByRole('radiogroup', { name: 'Progress area' })
    .getByRole('radio', { name: name === 'Timeline' ? 'Plan' : 'Tasks', exact: true });
  await hydrated(area);
  await area.tap();
  await expect(area).toHaveAttribute('aria-checked', 'true');
  const radio = page.getByRole('radiogroup', { name: 'Layout' }).getByRole('radio', { name, exact: true });
  await hydrated(radio);
  await radio.tap();
  await expect(radio).toHaveAttribute('aria-checked', 'true');
}

test.describe('project hub on phones @mobile', () => {
  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
  });

  test('an open tab past the edge of the section strip scrolls into view', async ({ page }) => {
    const tabs = await openHub(page, '?tab=mentorship');
    const mentorship = tabs.getByRole('link', { name: 'Mentorship' });
    await expect(mentorship).toHaveAttribute('aria-current', 'page');
    await expect.poll(() => mentorship.evaluate((el) => {
      const strip = el.parentElement!.getBoundingClientRect();
      const tab = el.getBoundingClientRect();
      return tab.left >= strip.left - 1 && tab.right <= strip.right + 1;
    })).toBe(true);
    await expect(tabs).toHaveAttribute('data-overflow-start', 'true');
  });

  test('the section strip fades the edge that has more tabs', async ({ page }) => {
    const tabs = await openHub(page);
    await expect(tabs).toHaveAttribute('data-overflow-end', 'true');
    await expect(tabs).not.toHaveAttribute('data-overflow-start', 'true');
  });

  test('the settings tab stays at the right edge however far the tabs scroll', async ({ page }) => {
    const tabs = await openHub(page);
    const settings = page.getByRole('link', { name: 'Settings', exact: true });
    const strip = (await tabs.boundingBox())!;
    const box = (await settings.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(strip.x + strip.width);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(Math.abs(box.y + box.height - (strip.y + strip.height))).toBeLessThanOrEqual(1);
    await expectTouchTarget(settings, 40, 'Settings tab');
    await settings.tap();
    await expect(settings).toHaveAttribute('aria-current', 'page');
    await expect(page).toHaveURL(/[?&]tab=settings/);
  });

  test('settings also open from the page menu', async ({ page }) => {
    await openHub(page);
    await page.getByRole('button', { name: 'More actions' }).tap();
    await page.getByRole('menuitem', { name: 'Settings', exact: true }).tap();
    await expect(page.getByRole('link', { name: 'Settings', exact: true })).toHaveAttribute('aria-current', 'page');
  });

  test('section tabs and the area and layout switches are big enough to tap', async ({ page }) => {
    const tabs = await openHub(page, '?tab=progress');
    await expectTouchTarget(tabs.getByRole('link', { name: 'Progress' }), 40, 'Progress tab');
    for (const [group, names] of [['Progress area', ['Tasks', 'Plan']], ['Layout', ['Board', 'List']]] as const) {
      const radios = page.getByRole('radiogroup', { name: group });
      await hydrated(radios);
      for (const name of names) {
        const box = (await radios.getByRole('radio', { name, exact: true }).boundingBox())!;
        expect(box.height, `${name} height`).toBeGreaterThanOrEqual(39.5);
      }
    }
  });

  test('Ask shows as an icon and Help is in the page menu, so the breadcrumb keeps room for the project name', async ({ page }) => {
    await openHub(page);
    const ask = page.getByRole('button', { name: 'Ask', exact: true });
    await expectTouchTarget(ask, 40, 'Ask');
    await expect(ask.locator('span.max-md\\:sr-only')).toHaveCSS('position', 'absolute');
    await expect(page.locator('[data-page-bar]').getByRole('button', { name: 'Help', exact: true })).toHaveCount(0);
    const crumb = page.locator('[data-page-bar] span.truncate', { hasText: 'DALI OS' }).first();
    await expect(crumb).toBeVisible();
    const fits = await crumb.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(fits, 'project crumb shows the whole name').toBe(true);
  });

  test('a long title in the trail gives way before the page buttons do', async ({ page }) => {
    await page.goto('/documents/agreement/ca-fall-2026');
    const ask = page.locator('[data-page-bar]').getByRole('button', { name: 'Ask', exact: true });
    await expectTouchTarget(ask, 40, 'Ask');
    const strip = page.locator('[data-page-bar] .overflow-x-auto');
    expect(await strip.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  });

  test('empty board columns stay short and the page, not each column, scrolls', async ({ page }) => {
    await openHub(page, '?tab=progress', EMPTY_PROJECT);
    await pickView(page, 'Board');
    const columns = page.getByTestId('board-column');
    const count = await columns.count();
    expect(count).toBeGreaterThan(1);
    for (let i = 0; i < count; i++) {
      const box = (await columns.nth(i).boundingBox())!;
      expect(box.height, `column ${i} height`).toBeLessThan(200);
    }
    const scrollers = await page.locator('[data-testid="board-column"] *').evaluateAll((els) =>
      els.filter((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY)).length,
    );
    expect(scrollers).toBe(0);
  });

  test('the collapsed backlog is one full-width row you can tap to open', async ({ page }) => {
    await openHub(page, '?tab=progress');
    await pickView(page, 'Board');
    const row = page.getByTestId('backlog-count').locator('xpath=ancestor::button[1]');
    await hydrated(row);
    await expectTouchTarget(row, 40, 'Backlog row');
    await expect(page.getByRole('button', { name: 'Expand backlog' })).toBeHidden();
    const add = page.getByRole('button', { name: 'Add task' }).first();
    const box = (await add.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(39.5);
  });

  test('the list view keeps its empty message on screen', async ({ page }) => {
    await openHub(page, '?tab=progress', EMPTY_PROJECT);
    await pickView(page, 'List');
    const empty = page.getByTestId('list-empty');
    await expect(empty).toBeVisible();
    await expectInViewport(page, empty.getByText(/^No tasks/), 'empty title');
    await assertNoHorizontalOverflow(page, { label: 'list view' });
  });

  test('the timeline scrolls its weeks sideways with every week number whole', async ({ page }) => {
    await openHub(page, '?tab=progress');
    await pickView(page, 'Timeline');
    const scroller = page.locator('[data-timeline-scroll]');
    await expect(scroller).toBeVisible({ timeout: 30_000 });
    const clipped = await scroller.locator('[data-column] span').evaluateAll((els) =>
      els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
    );
    expect(clipped).toEqual([]);
    expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    const controls = page.locator('[data-timeline-controls]');
    for (const name of ['Previous term', 'Next term']) {
      await expectInViewport(page, controls.getByRole('button', { name }), name);
    }
    await assertNoHorizontalOverflow(page, { label: 'timeline view' });
  });

  test('keyboard shortcut hints stay hidden on a touch screen', async ({ page }) => {
    await openHub(page, '?tab=progress');
    const newTask = page.getByRole('button', { name: /^New task/ }).first();
    await hydrated(newTask);
    await expect(newTask.locator('kbd')).toBeHidden();
    await newTask.tap();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const create = dialog.getByRole('button', { name: /Create task/ });
    await expect(create.locator('span.font-mono')).toBeHidden();
    const box = (await create.boundingBox())!;
    expect(box.height).toBeLessThan(48);
  });

  test('the sprint label and New task stay on one line at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await openHub(page, '?tab=progress');
    await pickView(page, 'Board');
    const sprint = page.getByRole('group', { name: 'Sprint' }).getByRole('button', { name: /Sprint|No sprints|All sprints/ });
    const newTask = page.getByRole('button', { name: /^New task/ }).first();
    for (const [label, el] of [['sprint', sprint], ['New task', newTask]] as const) {
      const box = (await el.boundingBox())!;
      expect(box.height, `${label} wraps`).toBeLessThan(48);
      await expectInViewport(page, el, label);
    }
    await assertNoHorizontalOverflow(page, { label: '320px hub' });
  });

  test('overview buttons and links are big enough to tap', async ({ page }) => {
    await openHub(page);
    const add = page.getByRole('button', { name: 'Add link' });
    await hydrated(add);
    await expectTouchTarget(add, 40, 'Add link');
    await expectTouchTarget(page.getByRole('button', { name: 'Manage partners' }), 40, 'Manage partners');
    await assertNoHorizontalOverflow(page, { label: 'overview' });
  });

  test('the projects list filter pill is tap-sized and cards are shorter', async ({ page }) => {
    await page.goto('/projects?f.status=Active', { waitUntil: 'domcontentloaded' });
    const remove = page.getByRole('button', { name: /^Remove .* filter$/ }).first();
    await hydrated(remove);
    await expectTouchTarget(remove, 40, 'Remove filter');
    const cover = page.locator('article.os-cover-card > div').first();
    const box = (await cover.boundingBox())!;
    expect(box.height).toBeLessThanOrEqual(121);
  });
});

async function openBand(page: Page) {
  const band = page.getByTestId('project-band');
  await openHub(page);
  await expect(band).toBeVisible();
  await hydrated(page.getByRole('navigation', { name: 'Project sections' }));
  return band;
}

test.describe('project band header on phones @mobile', () => {
  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
  });

  test('team avatars sit apart and Add icon is in the page menu', async ({ page }) => {
    const band = await openBand(page);
    const avatars = band.locator('.ring-os-band');
    const n = await avatars.count();
    for (let i = 1; i < n; i++) {
      const prev = (await avatars.nth(i - 1).boundingBox())!;
      const cur = (await avatars.nth(i).boundingBox())!;
      expect(cur.x, `avatar ${i} overlaps`).toBeGreaterThanOrEqual(prev.x + prev.width - 0.5);
    }
    await page.getByRole('button', { name: 'More actions' }).tap();
    await expect(page.getByRole('menuitem', { name: 'Add icon' })).toBeVisible();
  });

  test('the cover dialog shows Save without scrolling', async ({ page }) => {
    await openBand(page);
    await page.getByRole('button', { name: 'More actions' }).tap();
    await page.getByRole('menuitem', { name: 'Change cover' }).tap();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Save cover' })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
  });
});
