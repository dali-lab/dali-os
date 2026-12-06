import { devices, type Browser, type Page } from '@playwright/test';
import { test, expect, dismissFirstRunPrompts } from './fixtures';
import { assertNoHorizontalOverflow } from './helpers';
import { computedFontSizePx, expectInViewport, expectTouchTarget, expectVisibleOnTouch } from './mobile.helpers';
import { createLabDoc, deleteDocs, editorOf, EDITOR_READY, openDoc } from './docs.helpers';

const ADMIN = 'admin@dali.dartmouth.edu';
const baseURL = () => test.info().project.use.baseURL ?? 'http://localhost:3001';
const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

test.setTimeout(150_000);

const created: string[] = [];
test.afterAll(async () => {
  await deleteDocs(created);
});

async function desktopPage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ ...devices['Desktop Chrome'], baseURL: baseURL() });
  await dismissFirstRunPrompts(ctx, baseURL());
  const page = await ctx.newPage();
  await page.goto(`/dev-login-as?daliEmail=${encodeURIComponent(ADMIN)}`, { waitUntil: 'domcontentloaded' });
  return page;
}

async function newDoc(page: Page, label: string) {
  const id = await createLabDoc(page, `Mobile ${label} ${stamp()}`);
  created.push(id);
  return id;
}

async function setCover(page: Page, pageId: string) {
  const res = await page.request.post(`/api/documents/${pageId}`, {
    data: { coverImageUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

async function newDeck(page: Page) {
  const res = await page.request.post('/api/lab-documents', { data: { title: `Mobile deck ${stamp()}`, kind: 'Slides' } });
  expect(res.ok(), await res.text()).toBe(true);
  const id = ((await res.json()) as { id: string }).id;
  created.push(id);
  return id;
}

async function openDeckWithSlides(page: Page, deckId: string, count: number) {
  await page.goto(`/slides/${deckId}`, { waitUntil: 'domcontentloaded' });
  const toolbar = page.getByRole('toolbar', { name: 'Slide tools' });
  await expect(toolbar).toBeVisible(EDITOR_READY);
  for (let i = 0; i < count; i++) {
    await toolbar.getByRole('button', { name: 'New slide', exact: true }).click();
  }
  await expect(page.locator('[data-fit-box] > div').first()).toBeVisible({ timeout: 30_000 });
}

test.describe('documents on phones @mobile', () => {
  test('the cover Change and Remove buttons show without hover', async ({ page, loginAs, browser }) => {
    await loginAs({ daliEmail: ADMIN });
    const id = await newDoc(page, 'cover');
    await setCover(page, id);
    await openDoc(page, id);
    const change = page.getByRole('button', { name: 'Change', exact: true });
    await expectVisibleOnTouch(change, 'Change cover');
    await expectVisibleOnTouch(page.getByRole('button', { name: 'Remove', exact: true }), 'Remove cover');
    await expectTouchTarget(change, 36, 'Change cover');

    const desktop = await desktopPage(browser);
    await openDoc(desktop, id);
    const opacity = await desktop
      .getByRole('button', { name: 'Change', exact: true })
      .evaluate((el) => getComputedStyle(el.parentElement!).opacity);
    expect(opacity).toBe('0');
    await desktop.context().close();
  });

  test('editing text is 16px so iOS does not zoom', async ({ page, loginAs, browser }) => {
    await loginAs({ daliEmail: ADMIN });
    const id = await newDoc(page, 'font');
    await openDoc(page, id);
    expect(await computedFontSizePx(editorOf(page))).toBeGreaterThanOrEqual(16);

    const desktop = await desktopPage(browser);
    await openDoc(desktop, id);
    expect(await computedFontSizePx(editorOf(desktop))).toBe(15);
    await desktop.context().close();
  });

  test('the selection toolbar moves a block up on touch', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    const id = await newDoc(page, 'move');
    await openDoc(page, id);
    const editor = editorOf(page);
    await editor.click();
    await page.keyboard.type('first line');
    await page.keyboard.press('Enter');
    await page.keyboard.type('second line');
    await page.keyboard.press('Shift+Home');
    const moveUp = page.getByRole('button', { name: 'Move block up' });
    await expect(moveUp).toBeVisible({ timeout: 15_000 });
    await moveUp.click();
    await expect
      .poll(() => editor.locator('.bn-block-content').allInnerTexts())
      .toEqual(['second line', 'first line']);
  });
});

test.describe('slides on phones @mobile', () => {
  test('the editor gives the slide the width and opens slides and panel as overlays', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    const deckId = await newDeck(page);
    await openDeckWithSlides(page, deckId, 2);
    await expect(page.getByRole('navigation', { name: 'Slides' })).toHaveCount(0);
    await expect(page.getByRole('complementary', { name: 'Inspector' })).toHaveCount(0);
    const stage = page.locator('[data-fit-box] > div').first();
    expect((await stage.boundingBox())!.width).toBeGreaterThan(300);
    await assertNoHorizontalOverflow(page);

    const toolbar = page.getByRole('toolbar', { name: 'Slide tools' });
    await toolbar.getByRole('button', { name: 'Show slides' }).tap();
    const rail = page.getByRole('navigation', { name: 'Slides' });
    await expect(rail).toBeVisible();
    await expectInViewport(page, rail, 'slide list');
    await rail.getByRole('button', { name: 'Slide 1', exact: true }).tap({ position: { x: 12, y: 12 } });
    await expect(rail).toHaveCount(0);

    await toolbar.getByRole('button', { name: 'Show panel' }).tap();
    const inspector = page.getByRole('complementary', { name: 'Inspector' });
    await expect(inspector).toBeVisible();
    await expectInViewport(page, inspector, 'inspector');
  });

  test('a presenter can go back and end the show by touch', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    const deckId = await newDeck(page);
    await openDeckWithSlides(page, deckId, 2);
    await page.goto(`/slides/${deckId}/present`, { waitUntil: 'domcontentloaded' });
    const controls = page.getByTestId('present-touch-controls');
    await expect(controls).toBeVisible(EDITOR_READY);
    const next = controls.getByRole('button', { name: 'Next slide' });
    const prev = controls.getByRole('button', { name: 'Previous slide' });
    await expectTouchTarget(next, 40, 'Next slide');
    await expectTouchTarget(prev, 40, 'Previous slide');
    const end = controls.getByRole('button', { name: 'End presentation' });
    await expectTouchTarget(end, 40, 'End presentation');
    await end.tap();
    await expect(page).toHaveURL(new RegExp(`/slides/${deckId}(\\?.*)?$`), { timeout: 30_000 });
  });
});
