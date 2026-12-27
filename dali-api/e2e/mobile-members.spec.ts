import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { devices, type Browser, type Page } from '@playwright/test';
import { test, expect, dismissFirstRunPrompts } from './fixtures';
import { assertNoHorizontalOverflow } from './helpers';
import { expectInViewport } from './mobile.helpers';

const ADMIN = 'admin@dali.dartmouth.edu';
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://dali:dali@localhost:5432/dali';
const baseURL = () => test.info().project.use.baseURL ?? 'http://localhost:3001';
const stamp = `${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;

test.setTimeout(120_000);

async function sql<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]> {
  const client = new pg.Client(DATABASE_URL);
  await client.connect();
  try {
    return (await client.query(query, params)).rows as T[];
  } finally {
    await client.end();
  }
}

async function desktopPage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ ...devices['Desktop Chrome'], baseURL: baseURL() });
  await dismissFirstRunPrompts(ctx, baseURL());
  const page = await ctx.newPage();
  await page.goto(`/dev-login-as?daliEmail=${encodeURIComponent(ADMIN)}`, { waitUntil: 'domcontentloaded' });
  return page;
}

test.describe('members, core and admin on a phone @mobile', () => {
  for (const [route, ready] of [
    ['/core/access', 'table'],
    ['/admin/members', 'table'],
    ['/admin/site-users', 'table'],
    ['/mentorship', 'main'],
  ] as const) {
    test(`${route} does not scroll the page sideways`, async ({ page, loginAs }) => {
      await loginAs({ daliEmail: ADMIN });
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await page.locator(ready).first().waitFor({ timeout: 60_000 });
      await page.waitForTimeout(500);
      await assertNoHorizontalOverflow(page, { label: route });
    });
  }

  test.describe('member profile header', () => {
    const userId = `e2e-mobile-profile-${stamp}`;
    test.beforeAll(async () => {
      await sql(
        `INSERT INTO "User" (id, "firstName", "lastName", "updatedAt", "openToCoffeeChats", "openToResumeReviews")
         VALUES ($1, 'Alexandria', $2, now(), true, true)`,
        [userId, `Mobileprofile${stamp}`],
      );
    });
    test.afterAll(async () => {
      await sql(`DELETE FROM "User" WHERE id = $1`, [userId]);
    });

    test('fits on a phone with both request buttons reachable, and stays one row on desktop', async ({ page, loginAs, browser }) => {
      await loginAs({ daliEmail: ADMIN });
      await page.goto(`/members/${userId}`, { waitUntil: 'domcontentloaded' });
      const heading = page.getByRole('heading', { level: 1, name: /Alexandria/ });
      await heading.waitFor({ timeout: 60_000 });
      const coffee = page.getByRole('button', { name: /Coffee chat/ });
      const resume = page.getByRole('button', { name: /Resume review/ });
      await expectInViewport(page, coffee, 'Coffee chat');
      await expectInViewport(page, resume, 'Resume review');
      await expectInViewport(page, heading, 'name');
      expect((await heading.boundingBox())!.width).toBeGreaterThan(150);
      await assertNoHorizontalOverflow(page);
      await expect(async () => {
        await resume.click();
        await expect(page.getByText('Ask Alexandria to review your resume?')).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
      await page.getByRole('button', { name: 'Cancel' }).click();

      const desktop = await desktopPage(browser);
      await desktop.goto(`/members/${userId}`, { waitUntil: 'domcontentloaded' });
      const header = desktop.locator('header', { has: desktop.getByRole('heading', { level: 1, name: /Alexandria/ }) });
      await header.waitFor({ timeout: 60_000 });
      expect(await header.evaluate((el) => getComputedStyle(el).flexDirection)).toBe('row');
      const photo = (await header.locator(':scope > *').first().boundingBox())!;
      const name = (await desktop.getByRole('heading', { level: 1, name: /Alexandria/ }).boundingBox())!;
      expect(name.x).toBeGreaterThan(photo.x + photo.width);
      await desktop.context().close();
    });
  });

  test.describe('milestones', () => {
    const id = `e2e-mobile-ms-${stamp}`;
    let termCode = '';
    test.beforeAll(async () => {
      const [term] = await sql<{ id: string; code: string }>(`SELECT id, code FROM "Term" ORDER BY "sortKey" DESC LIMIT 1`);
      termCode = term.code;
      await sql(
        `INSERT INTO "CoreMilestone" (id, week, title, "termId", "updatedAt", position) VALUES ($1, 3, $2, $3, now(), 999)`,
        [id, `Mobile milestone ${stamp}`, term.id],
      );
    });
    test.afterAll(async () => {
      await sql(`DELETE FROM "CoreMilestone" WHERE id = $1`, [id]);
    });

    test('a row gives the title room and the drag handle owns the touch gesture', async ({ page, loginAs }) => {
      await loginAs({ daliEmail: ADMIN });
      await page.goto(`/core/milestones?term=${termCode}&week=3`, { waitUntil: 'domcontentloaded' });
      const titles = page.getByRole('textbox', { name: 'Title' });
      const findTitle = () => titles.evaluateAll((els, value) => els.findIndex((el) => (el as HTMLTextAreaElement).value === value), `Mobile milestone ${stamp}`);
      await expect.poll(findTitle, { timeout: 60_000 }).toBeGreaterThan(-1);
      const row = titles.nth(await findTitle()).locator('xpath=ancestor::li[1]');
      const grip = row.getByRole('button', { name: 'Drag to reorder' });
      expect(await grip.evaluate((el) => getComputedStyle(el).touchAction)).toBe('none');
      const gripBox = (await grip.boundingBox())!;
      expect(gripBox.height).toBeGreaterThan(24);
      const assignedTo = row.getByRole('button', { name: 'Assigned to' });
      const assignedToBox = (await assignedTo.boundingBox())!;
      expect(assignedToBox.y).toBeGreaterThan(gripBox.y + gripBox.height - 1);
      const title = row.getByRole('textbox', { name: 'Title' });
      expect((await title.boundingBox())!.width).toBeGreaterThan(120);
      await expectInViewport(page, row.getByRole('button', { name: 'Actions for this item' }), 'row menu');
    });
  });

  test('the week 5 forms dialog gives the form pickers the full width', async ({ page, loginAs }) => {
    const [pair] = await sql<{ termId: string }>(`SELECT "termId" FROM "MentorshipPair" WHERE "domainId" IS NOT NULL LIMIT 1`);
    await loginAs({ daliEmail: ADMIN });
    await page.goto(`/mentorship/browse?termId=${pair.termId}`, { waitUntil: 'domcontentloaded' });
    const open = page.getByRole('button', { name: 'Link forms' });
    await open.waitFor({ timeout: 60_000 });
    const panel = page.getByRole('tabpanel');
    await expect(async () => {
      await open.click();
      await expect(panel).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    expect((await panel.boundingBox())!.width).toBeGreaterThan(250);
    await expectInViewport(page, page.getByRole('tablist', { name: 'Domains' }), 'domain tabs');
  });

  test('directory row actions are big enough to tap', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    await page.goto('/members', { waitUntil: 'domcontentloaded' });
    const actions = page.getByRole('button', { name: /^Actions for / }).first();
    await actions.waitFor({ timeout: 60_000 });
    const box = (await actions.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(31.5);
    expect(box.height).toBeGreaterThanOrEqual(31.5);
  });

  test('the community map shows above the fold with its legend clear of the corner menu', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: ADMIN });
    await page.goto('/community', { waitUntil: 'domcontentloaded' });
    const aside = page.getByRole('complementary', { name: 'Map' });
    await aside.waitFor({ timeout: 60_000 });
    const viewport = page.viewportSize()!;
    const asideBox = (await aside.boundingBox())!;
    expect(asideBox.height).toBeLessThanOrEqual(viewport.height * 0.5 + 1);
    const legend = page.getByText('Alumni events', { exact: true }).locator('..').locator('..');
    await expectInViewport(page, legend, 'map legend');
    expect((await legend.boundingBox())!.y).toBeLessThan(viewport.height);
    await assertNoHorizontalOverflow(page);
  });
});
