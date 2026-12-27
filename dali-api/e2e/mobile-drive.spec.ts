import { devices, type Browser, type Locator, type Page } from '@playwright/test';
import { test, expect, dismissFirstRunPrompts } from './fixtures';
import { assertNoHorizontalOverflow } from './helpers';
import { expectInViewport, expectTouchTarget, expectVisibleOnTouch } from './mobile.helpers';

const ADMIN = 'admin@dali.dartmouth.edu';
const baseURL = () => test.info().project.use.baseURL ?? 'http://localhost:3001';

test.setTimeout(150_000);

async function desktopPage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ ...devices['Desktop Chrome'], baseURL: baseURL() });
  await dismissFirstRunPrompts(ctx, baseURL());
  await ctx.addInitScript(() => window.localStorage.setItem('dali_drive_view', 'list'));
  const page = await ctx.newPage();
  await page.goto(`/dev-login-as?daliEmail=${encodeURIComponent(ADMIN)}`, { waitUntil: 'domcontentloaded' });
  return page;
}

async function createDoc(page: Page, title: string, parentPageId?: string): Promise<string> {
  const res = await page.request.post('/api/lab-documents', { data: { title, kind: 'FreeForm' } });
  expect(res.ok(), `create doc failed: ${await res.text()}`).toBe(true);
  const { id } = (await res.json()) as { id: string };
  if (parentPageId) {
    const move = await page.request.post(`/api/pages/${id}/move`, { data: { parentPageId } });
    expect(move.ok(), `move failed: ${await move.text()}`).toBe(true);
  }
  return id;
}

async function createFolderWithDocs(page: Page, count: number) {
  const stamp = Date.now();
  const res = await page.request.post('/api/lab-documents', { data: { title: `E2E mobile ${stamp}`, kind: 'Folder' } });
  expect(res.ok(), `create folder failed: ${await res.text()}`).toBe(true);
  const { id: folderId } = (await res.json()) as { id: string };
  const docIds: string[] = [];
  for (let i = 0; i < count; i++) docIds.push(await createDoc(page, `E2E mobile doc ${String(i).padStart(2, '0')} ${stamp}`, folderId));
  return { folderId, docIds };
}

async function openFolder(page: Page, folderId: string, firstDocId: string) {
  await page.goto(`/drive?scope=lab&folder=${folderId}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('drive-list-pane')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId(`drive-item-doc-${firstDocId}`)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(300);
}

async function touchSwipe(page: Page, x: number, y0: number, y1: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + ((y1 - y0) * i) / steps }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

function scrolledBy(el: Locator) {
  return el.evaluate((node) => {
    let total = document.scrollingElement?.scrollTop ?? 0;
    for (let n: Element | null = node.parentElement; n; n = n.parentElement) total += n.scrollTop;
    return total;
  });
}

test.describe('Drive on phones @mobile', () => {
  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
  });

  test('a swipe that starts on a Drive row scrolls the page', async ({ page }) => {
    const { folderId, docIds } = await createFolderWithDocs(page, 18);
    await openFolder(page, folderId, docIds[0]);
    const row = page.getByTestId(`drive-item-doc-${docIds[2]}`);
    expect(await row.evaluate((el) => getComputedStyle(el).touchAction)).toBe('manipulation');
    const box = (await row.boundingBox())!;
    const before = await scrolledBy(row);
    const y = Math.min(box.y + box.height / 2, page.viewportSize()!.height - 60);
    await touchSwipe(page, box.x + 60, y, y - 350);
    await page.waitForTimeout(400);
    expect(await scrolledBy(row)).toBeGreaterThan(before + 50);
    await expect(page).toHaveURL(new RegExp(`folder=${folderId}`));
  });

  test('holding a row still opens its menu, and hold-then-move drags it', async ({ page }) => {
    const { folderId, docIds } = await createFolderWithDocs(page, 3);
    await openFolder(page, folderId, docIds[0]);
    const row = page.getByTestId(`drive-item-doc-${docIds[1]}`);
    const box = (await row.boundingBox())!;
    const x = box.x + 60;
    const y = box.y + box.height / 2;

    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await page.waitForTimeout(800);
    await expect(page.getByRole('menuitem', { name: /Rename/ })).toBeVisible();
    await expect(page.getByTestId('drive-drag-ghost')).toHaveCount(0);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitem', { name: /Rename/ })).toHaveCount(0);

    const drag = await page.context().newCDPSession(page);
    await drag.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await page.waitForTimeout(300);
    for (let i = 1; i <= 6; i++) {
      await drag.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + i * 10 }] });
      await page.waitForTimeout(16);
    }
    await expect(page.getByTestId('drive-drag-ghost')).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.getByRole('menuitem', { name: /Rename/ })).toHaveCount(0);
    await drag.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await drag.detach();
    await expect(page.getByTestId('drive-drag-ghost')).toHaveCount(0);
  });

  test('list view fits a phone: names are readable and the actions button is visible, tappable and inside the pane', async ({ page, browser }) => {
    const { folderId, docIds } = await createFolderWithDocs(page, 2);
    await openFolder(page, folderId, docIds[0]);
    await assertNoHorizontalOverflow(page, { label: 'drive list' });
    const row = page.getByTestId(`drive-item-doc-${docIds[0]}`);
    const title = row.getByText(/E2E mobile doc 00/);
    expect((await title.boundingBox())!.width).toBeGreaterThan(80);
    await expect(page.getByTestId('drive-sort-modified')).toBeHidden();
    const actions = page.getByTestId(`drive-item-actions-${docIds[0]}`);
    await expectVisibleOnTouch(actions, 'row actions');
    await expectTouchTarget(actions, 40, 'row actions');
    const pane = (await page.getByTestId('drive-list-pane').boundingBox())!;
    const a = (await actions.boundingBox())!;
    expect(a.x + a.width).toBeLessThanOrEqual(pane.x + pane.width + 1);
    await expectInViewport(page, actions, 'row actions');

    await actions.tap();
    await expect(page.getByRole('menuitem', { name: /Rename/ })).toBeVisible();

    const desk = await desktopPage(browser);
    await desk.goto(`/drive?scope=lab&folder=${folderId}`, { waitUntil: 'domcontentloaded' });
    await expect(desk.getByTestId('drive-list-pane')).toBeVisible({ timeout: 90_000 });
    const deskActions = desk.getByTestId(`drive-item-actions-${docIds[0]}`);
    await expect(deskActions).toBeAttached({ timeout: 90_000 });
    expect(await deskActions.evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
    await expect(desk.getByTestId('drive-sort-modified')).toBeVisible();
    await expect(desk.getByTestId('drive-select-mode')).toBeVisible();
    const deskCols = await desk.getByTestId('drive-list-header').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    expect(deskCols).toBe(6);
    await desk.context().close();
  });

  test('a touch tablet keeps every list column and widens the actions column for 40px buttons', async ({ page, browser }) => {
    const { folderId, docIds } = await createFolderWithDocs(page, 1);
    const ctx = await browser.newContext({ ...devices['Pixel 7'], viewport: { width: 1280, height: 900 }, baseURL: baseURL() });
    await dismissFirstRunPrompts(ctx, baseURL());
    await ctx.addInitScript(() => window.localStorage.setItem('dali_drive_view', 'list'));
    const tab = await ctx.newPage();
    await tab.goto(`/dev-login-as?daliEmail=${encodeURIComponent(ADMIN)}`, { waitUntil: 'domcontentloaded' });
    await openFolder(tab, folderId, docIds[0]);
    const cols = await tab.getByTestId('drive-list-header').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').map(parseFloat));
    expect(cols).toHaveLength(6);
    expect(cols[5]).toBeGreaterThanOrEqual(80);
    await expect(tab.getByTestId('drive-sort-modified')).toBeVisible();
    await ctx.close();
  });

  test('the spaces list opens from a button on a phone and closes once a space is picked', async ({ page }) => {
    await page.goto('/drive', { waitUntil: 'domcontentloaded' });
    const menu = page.getByTestId('drive-places-button');
    await expect(menu).toContainText('Home', { timeout: 90_000 });
    await expect(page.getByTestId('drive-spaces-column')).toBeHidden();
    await assertNoHorizontalOverflow(page, { label: 'drive home' });
    const drawer = page.getByRole('dialog', { name: 'Places' });
    await expect(async () => {
      await menu.tap();
      await expect(drawer).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 60_000 });
    const lab = drawer.getByTestId('drive-space-lab');
    await expectTouchTarget(lab, 40, 'Lab');
    await lab.tap();
    await expect(page).toHaveURL(/scope=lab/);
    await expect(drawer).toHaveCount(0);
    await expect(menu).toContainText('Lab');
  });

  test('a tap on a document opens it', async ({ page }) => {
    const { folderId, docIds } = await createFolderWithDocs(page, 1);
    await openFolder(page, folderId, docIds[0]);
    await page.getByTestId(`drive-item-doc-${docIds[0]}`).getByText(/E2E mobile doc 00/).tap();
    await expect(page).toHaveURL(new RegExp(`/documents/${docIds[0]}`), { timeout: 60_000 });
  });

  test('Select mode lets a phone pick several items for the bulk bar', async ({ page }) => {
    const { folderId, docIds } = await createFolderWithDocs(page, 2);
    await openFolder(page, folderId, docIds[0]);
    const select = page.getByTestId('drive-select-mode');
    await expect(select).toBeVisible();
    await select.tap();
    await page.getByTestId(`drive-item-doc-${docIds[0]}`).getByText(/E2E mobile doc 00/).tap();
    await page.getByTestId(`drive-item-doc-${docIds[1]}`).getByText(/E2E mobile doc 01/).tap();
    const bar = page.getByTestId('drive-bulk-bar');
    await expect(bar.getByText('2 selected')).toBeVisible();
    await expectInViewport(page, bar, 'bulk bar');
    await expect(page).toHaveURL(new RegExp(`folder=${folderId}`));
    await assertNoHorizontalOverflow(page, { label: 'drive select mode' });
  });

  test('a phone opens Drive in list view when no view is saved', async ({ page }) => {
    await page.addInitScript(() => window.localStorage.removeItem('dali_drive_view'));
    await page.goto('/drive?scope=lab', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('drive-list-pane')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('drive-columns')).toHaveCount(0);
  });

  test('Trash shows Restore on touch, with Delete for good in the row menu', async ({ page }) => {
    const { folderId, docIds } = await createFolderWithDocs(page, 1);
    await openFolder(page, folderId, docIds[0]);
    await page.getByTestId(`drive-item-actions-${docIds[0]}`).tap();
    await page.getByRole('menuitem', { name: /Delete/ }).tap();
    const confirm = page.getByRole('dialog').getByRole('button', { name: /Delete|Move to trash/ });
    if (await confirm.isVisible().catch(() => false)) await confirm.tap();
    await expect(page.getByTestId(`drive-item-doc-${docIds[0]}`)).toHaveCount(0, { timeout: 30_000 });

    await page.goto('/drive?scope=trash');
    const trash = page.getByTestId('drive-trash');
    await expect(trash).toBeVisible({ timeout: 90_000 });
    await assertNoHorizontalOverflow(page, { label: 'trash' });
    const restore = trash.getByRole('button', { name: 'Restore' }).first();
    await expectVisibleOnTouch(restore, 'restore');
    await expectTouchTarget(restore, 40, 'restore');
    await expectInViewport(page, restore, 'restore');
    await trash.getByRole('button', { name: /^Actions for/ }).first().tap();
    await expectInViewport(page, page.getByRole('menuitem', { name: 'Delete for good' }), 'delete for good');
  });

  test('the move picker gives each subfolder a finger-sized open button', async ({ page }) => {
    const { folderId, docIds } = await createFolderWithDocs(page, 1);
    await page.request.post('/api/lab-documents', { data: { title: `E2E mobile child ${Date.now()}`, kind: 'Folder' } }).then(async (r) => {
      const { id } = (await r.json()) as { id: string };
      await page.request.post(`/api/pages/${id}/move`, { data: { parentPageId: folderId } });
    });
    await openFolder(page, folderId, docIds[0]);
    await page.getByTestId(`drive-item-actions-${docIds[0]}`).tap();
    await page.getByRole('menuitem', { name: /Move to/ }).tap();
    await page.getByRole('dialog').getByRole('button', { name: 'All drives' }).tap();
    const openBtn = page.getByRole('dialog').getByRole('button', { name: /^Open / }).first();
    await expect(openBtn).toBeVisible({ timeout: 30_000 });
    await expectTouchTarget(openBtn, 40, 'open folder chevron');
  });
});

test.describe('Help and developer docs on phones @mobile', () => {
  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
  });

  for (const path of ['/help', '/help/articles/admin', '/docs']) {
    test(`${path} gives the article the full width and puts topics in a menu`, async ({ page }) => {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      const menu = page.getByTestId('docs-mobile-nav');
      await expect(menu).toBeVisible({ timeout: 90_000 });
      const main = page.locator('main article, main main, article').first();
      await expect(main).toBeVisible();
      expect((await main.boundingBox())!.width).toBeGreaterThanOrEqual(300);
      await assertNoHorizontalOverflow(page, { label: path });
      const drawer = page.getByRole('dialog');
      await expect(async () => {
        await menu.tap();
        await expect(drawer.getByRole('navigation')).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 60_000 });
      const link = drawer.getByRole('link').first();
      const href = await link.getAttribute('href');
      await link.tap();
      await expect(page).toHaveURL(new RegExp(href!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });
  }

  test('desktop keeps the side nav and no topics button', async ({ browser }) => {
    const desk = await desktopPage(browser);
    await desk.goto('/help', { waitUntil: 'domcontentloaded' });
    await expect(desk.getByRole('navigation', { name: 'Help' })).toBeVisible({ timeout: 90_000 });
    await expect(desk.getByTestId('docs-mobile-nav')).toBeHidden();
    await desk.context().close();
  });
});

test.describe('Download page on phones @mobile', () => {
  test('a phone is told the desktop app runs on a computer instead of getting an installer', async ({ page, loginAs, browser }) => {
    await loginAs({ daliEmail: ADMIN });
    await page.goto('/download', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('download-mobile')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByText(/runs on a computer/)).toBeVisible();
    await expect(page.getByRole('link', { name: /Download for/ })).toHaveCount(0);

    const desk = await desktopPage(browser);
    await desk.goto('/download', { waitUntil: 'domcontentloaded' });
    await expect(desk.getByRole('link', { name: /Download for/ })).toBeVisible({ timeout: 90_000 });
    await expect(desk.getByTestId('download-mobile')).toHaveCount(0);
    await desk.context().close();
  });
});
