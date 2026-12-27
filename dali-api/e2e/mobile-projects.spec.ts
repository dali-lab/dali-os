import { devices, type Browser, type Locator, type Page } from '@playwright/test';
import { test, expect, dismissFirstRunPrompts } from './fixtures';
import { assertNoHorizontalOverflow } from './helpers';
import { expectInViewport, expectTouchTarget } from './mobile.helpers';

const ADMIN = 'admin@dali.dartmouth.edu';
const PROJECT_ID = 'project-dali-os';
const baseURL = () => test.info().project.use.baseURL ?? 'http://localhost:3001';

test.use({ timezoneId: 'UTC' });
test.setTimeout(120_000);

async function desktopPage(browser: Browser, email: string): Promise<Page> {
  const ctx = await browser.newContext({ ...devices['Desktop Chrome'], baseURL: baseURL(), timezoneId: 'UTC' });
  await dismissFirstRunPrompts(ctx, baseURL());
  const page = await ctx.newPage();
  await page.goto(`/dev-login-as?daliEmail=${encodeURIComponent(email)}`, { waitUntil: 'domcontentloaded' });
  return page;
}

/** A real touch gesture through CDP, so the browser decides whether to scroll. */
async function touchGesture(page: Page, x: number, y0: number, y1: number, holdMs = 0) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
  if (holdMs) await page.waitForTimeout(holdMs);
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + ((y1 - y0) * i) / steps }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** How far the grid and every scroller around it are scrolled, added up. */
function scrolledBy(column: Locator) {
  return column.evaluate((el) => {
    let total = document.scrollingElement?.scrollTop ?? 0;
    for (let n: Element | null = el.parentElement; n; n = n.parentElement) total += n.scrollTop;
    return total;
  });
}

/** Resolves once React has hydrated the element, so its handlers are live. */
async function waitForHydration(locator: Locator) {
  await expect(locator).toBeVisible({ timeout: 90_000 });
  await expect
    .poll(() => locator.evaluate((el) => Object.keys(el).some((k) => k.startsWith('__reactProps'))), { timeout: 90_000 })
    .toBe(true);
  await locator.page().waitForTimeout(300);
}

async function openDayView(page: Page) {
  await page.goto('/calendar?view=day', { waitUntil: 'domcontentloaded' });
  const column = page.locator('.cursor-crosshair').first();
  await waitForHydration(column);
  return column;
}

async function gridPoint(page: Page, column: Locator) {
  const box = (await column.boundingBox())!;
  const vh = page.viewportSize()!.height;
  return { x: box.x + box.width / 2, y: Math.min(vh - 120, Math.max(box.y + 40, vh / 2 + 120)) };
}

test.describe('calendar grid on phones @mobile', () => {
  test('a swipe on the day grid scrolls it and opens no new event', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    const column = await openDayView(page);
    const { x, y } = await gridPoint(page, column);
    const before = await scrolledBy(column);

    await touchGesture(page, x, y, y - 250);
    await page.waitForTimeout(600);

    expect(await scrolledBy(column)).toBeGreaterThan(before + 50);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('a quick tap on the day grid opens no new event', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    const column = await openDayView(page);
    const { x, y } = await gridPoint(page, column);
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(800);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('press and hold, then drag, opens New event without scrolling the page', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    const column = await openDayView(page);
    const { x, y } = await gridPoint(page, column);
    const before = await scrolledBy(column);

    await touchGesture(page, x, y, y + 80, 700);

    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 15_000 });
    expect(Math.abs((await scrolledBy(column)) - before)).toBeLessThan(5);
  });

  test('the day view fits the phone without sideways scrolling', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    const column = await openDayView(page);
    await assertNoHorizontalOverflow(page, { label: '/calendar?view=day' });
    const section = column.locator('xpath=ancestor::section[1]');
    await expect.poll(() => section.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await expectInViewport(page, column, 'day column');
    await expectInViewport(page, page.getByRole('button', { name: 'Add event' }), 'Add event');
  });

  test('a mouse click on the desktop grid still opens New event at once', async ({ browser }) => {
    const page = await desktopPage(browser, ADMIN);
    try {
      await page.goto('/calendar?view=day', { waitUntil: 'domcontentloaded' });
      const column = page.locator('.cursor-crosshair').first();
      await waitForHydration(column);
      const box = (await column.boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, 400);
      await expect(page.getByRole('dialog')).toBeVisible({ timeout: 15_000 });
    } finally {
      await page.context().close();
    }
  });
});

test.describe('project progress on phones @mobile', () => {
  const title = `E2E mobile panel ${Date.now()}`;
  let taskId = '';

  test.beforeAll(async ({ playwright, baseURL: base }) => {
    const ctx = await playwright.request.newContext({ baseURL: base });
    await ctx.get(`/dev-login-as?daliEmail=${ADMIN}`);
    const res = await ctx.post(`/api/projects/${PROJECT_ID}/tasks`, { data: { title, status: 'Todo' } });
    expect(res.ok()).toBe(true);
    taskId = ((await res.json()) as { id: string }).id;
    await ctx.dispose();
  });

  test.afterAll(async ({ playwright, baseURL: base }) => {
    if (!taskId) return;
    const ctx = await playwright.request.newContext({ baseURL: base });
    await ctx.get(`/dev-login-as?daliEmail=${ADMIN}`);
    await ctx.delete(`/api/tasks/${taskId}`);
    await ctx.dispose();
  });

  test('tapping a card opens its panel over the board, and Close returns to the board', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    await page.goto(`/projects/${PROJECT_ID}?tab=progress`, { waitUntil: 'domcontentloaded' });
    const card = page.locator('[data-testid="progress-card"]').filter({ hasText: title });
    await waitForHydration(card);
    await card.tap();

    const panel = page.locator('[data-side-panel]');
    await expect(panel).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => panel.evaluate((el) => el.getAnimations().length)).toBe(0);
    await expect(panel).toBeInViewport({ ratio: 0.9 });
    const box = (await panel.boundingBox())!;
    const vp = page.viewportSize()!;
    expect(box.y).toBeLessThanOrEqual(1);
    expect(box.x).toBeLessThanOrEqual(1);
    expect(box.width).toBeGreaterThanOrEqual(vp.width - 1);
    const onTop = await page.evaluate(
      ([cx, cy]) => !!document.elementFromPoint(cx, cy)?.closest('[data-side-panel]'),
      [vp.width / 2, vp.height / 2],
    );
    expect(onTop).toBe(true);

    await page.getByRole('button', { name: 'Close panel' }).tap();
    await expect(panel).toHaveCount(0);
  });

  test('the panel keeps its place beside the board on desktop', async ({ browser }) => {
    const page = await desktopPage(browser, ADMIN);
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/projects/${PROJECT_ID}?tab=progress`, { waitUntil: 'domcontentloaded' });
      const card = page.locator('[data-testid="progress-card"]').filter({ hasText: title });
      await waitForHydration(card);
      await card.click();
      const panel = page.locator('[data-side-panel]');
      await expect(panel).toBeVisible({ timeout: 15_000 });
      const box = (await panel.boundingBox())!;
      expect(box.width).toBeLessThan(600);
      expect(box.x + box.width).toBeGreaterThanOrEqual(1439);
      const board = (await card.boundingBox())!;
      expect(board.x + board.width).toBeLessThanOrEqual(box.x);
    } finally {
      await page.context().close();
    }
  });

  test('the New task close button is big enough to tap', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    await page.goto(`/projects/${PROJECT_ID}?tab=progress`, { waitUntil: 'domcontentloaded' });
    const newTask = page.getByRole('button', { name: /^New task/ }).first();
    await waitForHydration(newTask);
    await newTask.tap();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const close = dialog.getByRole('button', { name: 'Close', exact: true });
    await expectTouchTarget(close, 40, 'New task close');
    await close.tap();
    await expect(dialog).toHaveCount(0);
  });

  test('the list selection bar uses the full phone width and its buttons are tap-sized', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    await page.goto(`/projects/${PROJECT_ID}?tab=progress&view=list&sprint=all`, { waitUntil: 'domcontentloaded' });
    const selectAll = page.getByRole('checkbox', { name: 'Select all tasks' });
    await waitForHydration(selectAll);
    await selectAll.check({ force: true });

    const bar = page.getByTestId('list-bulk-bar');
    await expect(bar).toBeVisible();
    await expect.poll(() => bar.evaluate((el) => el.getAnimations().length)).toBe(0);
    await expectInViewport(page, bar, 'selection bar');
    const box = (await bar.boundingBox())!;
    expect(box.width).toBeGreaterThan(page.viewportSize()!.width * 0.8);
    expect(box.height).toBeLessThan(110);

    for (const name of ['Status', 'Deadline', 'Owner', 'Story', 'To backlog', 'Clear selection']) {
      await expectTouchTarget(bar.getByRole('button', { name, exact: true }), 40, name);
    }
    await bar.getByRole('button', { name: 'Clear selection' }).tap();
    await expect(bar).toHaveCount(0);
  });
});
