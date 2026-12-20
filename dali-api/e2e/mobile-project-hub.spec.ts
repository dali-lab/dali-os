import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { assertNoHorizontalOverflow, setFeatureFlag } from './helpers';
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
  const tabs = page.getByRole('tablist', { name: 'Project sections' });
  await hydrated(tabs);
  return tabs;
}

async function pickView(page: Page, name: 'Board' | 'List' | 'Timeline') {
  const radio = page.getByRole('radiogroup', { name: 'Progress view' }).getByRole('radio', { name, exact: true });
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
    const mentorship = tabs.getByRole('tab', { name: 'Mentorship' });
    await expect(mentorship).toHaveAttribute('aria-selected', 'true');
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

  test('the settings gear sits on the tab row, not on a row of its own', async ({ page }) => {
    const tabs = await openHub(page);
    const gear = page.getByRole('button', { name: 'Settings', exact: true });
    const tabsBox = (await tabs.boundingBox())!;
    const gearBox = (await gear.boundingBox())!;
    expect(Math.abs(gearBox.y + gearBox.height / 2 - (tabsBox.y + tabsBox.height / 2))).toBeLessThan(8);
    await expectInViewport(page, gear, 'Settings gear');
    await expectTouchTarget(gear, 40, 'Settings gear');
  });

  test('section tabs and the view switch are big enough to tap', async ({ page }) => {
    const tabs = await openHub(page);
    await expectTouchTarget(tabs.getByRole('tab', { name: 'Progress' }), 40, 'Progress tab');
    const views = page.getByRole('radiogroup', { name: 'Progress view' });
    await hydrated(views);
    for (const name of ['Board', 'List', 'Timeline']) {
      const box = (await views.getByRole('radio', { name, exact: true }).boundingBox())!;
      expect(box.height, `${name} height`).toBeGreaterThanOrEqual(39.5);
    }
  });

  test('Help and Ask show as icons so the breadcrumb keeps room for the project name', async ({ page }) => {
    await openHub(page);
    const ask = page.getByRole('button', { name: 'Ask', exact: true });
    await expectTouchTarget(ask, 40, 'Ask');
    await expect(ask.locator('span.max-md\\:sr-only')).toHaveCSS('position', 'absolute');
    const crumb = page.locator('[data-page-bar] span.truncate', { hasText: 'DALI OS' }).first();
    await expect(crumb).toBeVisible();
    const fits = await crumb.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(fits, 'project crumb shows the whole name').toBe(true);
  });

  test('empty board columns stay short and the page, not each column, scrolls', async ({ page }) => {
    await openHub(page, '', EMPTY_PROJECT);
    await pickView(page, 'Board');
    const columns = page.locator('.flex-shrink-0.rounded-os-item.bg-os-card');
    const count = await columns.count();
    expect(count).toBeGreaterThan(1);
    for (let i = 0; i < count; i++) {
      const box = (await columns.nth(i).boundingBox())!;
      expect(box.height, `column ${i} height`).toBeLessThan(200);
    }
    const scrollers = await page.locator('.flex-shrink-0.rounded-os-item.bg-os-card *').evaluateAll((els) =>
      els.filter((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY)).length,
    );
    expect(scrollers).toBe(0);
  });

  test('the collapsed backlog is one full-width row you can tap to open', async ({ page }) => {
    await openHub(page);
    await pickView(page, 'Board');
    const row = page.getByTestId('backlog-count').locator('xpath=ancestor::button[1]');
    await hydrated(row);
    await expectTouchTarget(row, 40, 'Backlog row');
    await expect(row).toHaveAccessibleName('Expand backlog');
    await row.click();
    await expect(page.getByRole('button', { name: 'Collapse backlog' })).toHaveAttribute('aria-expanded', 'true');
    const add = page.getByRole('button', { name: 'Add task' }).first();
    const box = (await add.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(39.5);
  });

  test('the list view keeps its empty message on screen', async ({ page }) => {
    await openHub(page, '', EMPTY_PROJECT);
    await pickView(page, 'List');
    const empty = page.getByTestId('list-empty');
    await expect(empty).toBeVisible();
    await expectInViewport(page, empty.getByText(/^No tasks/), 'empty title');
    await assertNoHorizontalOverflow(page, { label: 'list view' });
  });

  test('the timeline scrolls its weeks sideways with every week number whole', async ({ page }) => {
    await openHub(page);
    await pickView(page, 'Timeline');
    const scroller = page.locator('[data-timeline-scroll]');
    await expect(scroller).toBeVisible({ timeout: 30_000 });
    const clipped = await scroller.locator('[data-column] span').evaluateAll((els) =>
      els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
    );
    expect(clipped).toEqual([]);
    expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    const controls = page.locator('[data-timeline-controls]');
    for (const name of ['This term', 'All epics']) {
      await expectInViewport(page, controls.getByRole('radio', { name }), name);
    }
    await assertNoHorizontalOverflow(page, { label: 'timeline view' });
  });

  test('keyboard shortcut hints stay hidden on a touch screen', async ({ page }) => {
    await openHub(page);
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
    await openHub(page);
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

  test('details links are big enough to tap', async ({ page }) => {
    await openHub(page, '?tab=details');
    const link = page.getByRole('button', { name: '+ Link organization' });
    await hydrated(link);
    await expectTouchTarget(link, 40, 'Link organization');
    await expectTouchTarget(page.getByRole('button', { name: /Organizations \(/ }), 40, 'Organizations');
  });

  test('the projects list filter pill is tap-sized and cards are shorter', async ({ page }) => {
    await page.goto('/projects', { waitUntil: 'domcontentloaded' });
    const remove = page.getByRole('button', { name: /^Remove .* filter$/ }).first();
    await hydrated(remove);
    await expectTouchTarget(remove, 40, 'Remove filter');
    const cover = page.locator('a[href^="/projects/"] img, a[href^="/projects/"] [class*="h-[120px]"]').first();
    const box = (await cover.boundingBox())!;
    expect(box.height).toBeLessThanOrEqual(121);
  });
});

async function openBand(page: Page) {
  const band = page.getByTestId('project-band');
  // Flag rows are cached for 15s per server process, so the band can take a reload or two to appear.
  await openHub(page);
  await expect(async () => {
    if (!(await band.isVisible())) await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(band).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  await hydrated(page.getByRole('tablist', { name: 'Project sections' }));
  return band;
}

test.describe('project band header on phones @mobile', () => {
  test.beforeAll(async () => {
    await setFeatureFlag('project-band-header', true);
  });

  test.afterAll(async () => {
    await setFeatureFlag('project-band-header', false);
  });

  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
  });

  test('team avatars sit apart and Add icon reads on the band', async ({ page }) => {
    const band = await openBand(page);
    const avatars = band.locator('.ring-os-band');
    const n = await avatars.count();
    for (let i = 1; i < n; i++) {
      const prev = (await avatars.nth(i - 1).boundingBox())!;
      const cur = (await avatars.nth(i).boundingBox())!;
      expect(cur.x, `avatar ${i} overlaps`).toBeGreaterThanOrEqual(prev.x + prev.width - 0.5);
    }
    const addIcon = band.getByRole('button', { name: 'Add icon' });
    await expectTouchTarget(addIcon, 40, 'Add icon');
    await expect(addIcon).toHaveClass(/text-os-on-band-meta/);
  });

  test('the cover dialog shows Save without scrolling', async ({ page }) => {
    const band = await openBand(page);
    const change = band.getByRole('button', { name: 'Change cover' });
    await hydrated(change);
    await change.tap();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Save cover' })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
  });
});
