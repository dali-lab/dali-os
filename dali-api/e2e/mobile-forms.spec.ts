import { randomBytes } from 'node:crypto';
import { devices, type Browser, type Page } from '@playwright/test';
import pg from 'pg';
import { test, expect, dismissFirstRunPrompts } from './fixtures';
import { assertNoHorizontalOverflow } from './helpers';
import { createForm, FORM_CREATOR } from './forms.helpers';
import { expectTouchTarget, expectVisibleOnTouch } from './mobile.helpers';

const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://dali:dali@localhost:5432/dali';
const ADMIN = 'admin@dali.dartmouth.edu';
const baseURL = () => test.info().project.use.baseURL ?? 'http://localhost:3001';

test.setTimeout(90_000);

async function withClient<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client(DATABASE_URL);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function desktopPage(browser: Browser, email: string): Promise<Page> {
  const ctx = await browser.newContext({ ...devices['Desktop Chrome'], baseURL: baseURL() });
  await dismissFirstRunPrompts(ctx, baseURL());
  const page = await ctx.newPage();
  await page.goto(`/dev-login-as?daliEmail=${encodeURIComponent(email)}`, { waitUntil: 'domcontentloaded' });
  return page;
}

test.describe('email on phones @mobile', () => {
  test.skip(!!process.env.CI, 'Email demo data only exists on the Vite dev server; MobileMailboxPicker and ThreadView DOM tests cover CI.');

  test('a mailbox and folder picker replaces the hidden rail, and desktop keeps the rail', async ({ page, loginAs, browser }) => {
    await loginAs({ daliEmail: ADMIN });
    await page.goto('/email?demo=1', { waitUntil: 'domcontentloaded' });

    const folder = page.locator('button[aria-label="Folder"]');
    await expect(folder).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('navigation', { name: 'Inboxes' })).toBeHidden();

    await expect(async () => {
      await folder.click();
      await expect(page.getByRole('option', { name: /^Drafts/ })).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 60_000 });
    await page.getByRole('option', { name: /^Drafts/ }).click();
    await expect(page).toHaveURL(/[?&]view=drafts/);
    await expect(folder).toHaveText(/^Drafts/);

    const mailbox = page.locator('button[aria-label="Mailbox"]');
    await mailbox.click();
    await page.getByRole('option', { name: 'Partnerships' }).click();
    await expect(page).toHaveURL(/[?&]inbox=partners/);
    await expect(page).not.toHaveURL(/view=drafts/);
    await expect(mailbox).toHaveText('Partnerships');

    await mailbox.click();
    await page.getByRole('option', { name: 'All inboxes' }).click();
    await expect(page).not.toHaveURL(/inbox=/);
    await assertNoHorizontalOverflow(page, { label: '/email' });

    const desktop = await desktopPage(browser, ADMIN);
    try {
      await desktop.goto('/email?demo=1', { waitUntil: 'domcontentloaded' });
      await expect(desktop.getByRole('navigation', { name: 'Inboxes' })).toBeVisible({ timeout: 60_000 });
      await expect(desktop.locator('button[aria-label="Folder"]')).toBeHidden();
    } finally {
      await desktop.context().close();
    }
  });

  test('your own comment shows its delete button on touch, and stays hover-only on desktop', async ({ page, loginAs, browser }) => {
    await loginAs({ daliEmail: ADMIN });
    await page.goto('/email?demo=1&t=partners~t-partner-kickoff', { waitUntil: 'domcontentloaded' });
    const del = page.getByRole('button', { name: 'Delete comment' });
    await expect(del).toBeAttached({ timeout: 60_000 });
    await expectVisibleOnTouch(del, 'Delete comment');

    const desktop = await desktopPage(browser, ADMIN);
    try {
      await desktop.goto('/email?demo=1&t=partners~t-partner-kickoff', { waitUntil: 'domcontentloaded' });
      const desktopDel = desktop.getByRole('button', { name: 'Delete comment' });
      await expect(desktopDel).toBeAttached({ timeout: 60_000 });
      await desktop.mouse.move(0, 0);
      expect(await desktopDel.evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
    } finally {
      await desktop.context().close();
    }
  });
});

test.describe('form results on phones @mobile', () => {
  test('answer labels wrap in full above the bar instead of truncating', async ({ page, loginAs }) => {
    const suffix = randomBytes(3).toString('hex');
    const longOption = `A much longer answer option that never fits in a narrow label lane ${suffix}`;
    await loginAs({ daliEmail: FORM_CREATOR });
    const formId = await createForm(page, `E2E mobile results ${suffix}`);
    await withClient(async (c) => {
      const questions = [{ key: 'q1', type: 'select', required: false, data: { label: 'Pick one', options: [longOption, 'Short'] } }];
      const { rows } = await c.query(`SELECT "createdById" FROM "Form" WHERE id = $1`, [formId]);
      const creatorId = rows[0].createdById as string;
      await c.query(
        `INSERT INTO "FormVersion" (id, "versionNumber", questions, "formId", "createdById") VALUES ($1, 1, $2::jsonb, $3, $4)`,
        [`${formId}-v1`, JSON.stringify(questions), formId, creatorId],
      );
      await c.query(
        `INSERT INTO "FormSubmission" (id, "updatedAt", "formId", "formVersionId", "userId", answers)
         VALUES ($1, now(), $2, $3, $4, $5::jsonb)`,
        [`${formId}-s1`, formId, `${formId}-v1`, creatorId, JSON.stringify({ q1: longOption })],
      );
      await c.query(`UPDATE "Form" SET published = true, "draftQuestions" = $2::jsonb WHERE id = $1`, [formId, JSON.stringify(questions)]);
    });

    await page.goto(`/forms/edit/${formId}?view=results`, { waitUntil: 'domcontentloaded' });
    const label = page.locator(`span[title="${longOption}"]`);
    await expect(label).toBeVisible({ timeout: 60_000 });
    const fits = await label.evaluate((el) => el.scrollWidth <= el.clientWidth && getComputedStyle(el).textOverflow !== 'ellipsis');
    expect(fits).toBe(true);
    const bar = label.locator('xpath=following-sibling::div[1]');
    const [labelBox, barBox] = [await label.boundingBox(), await bar.boundingBox()];
    expect(barBox!.y).toBeGreaterThanOrEqual(labelBox!.y + labelBox!.height - 1);
    expect(barBox!.width).toBeGreaterThan(150);
    await assertNoHorizontalOverflow(page, { label: 'form results' });
  });
});

test.describe('apply form on phones @mobile', () => {
  test('header keeps the status clear of the title and remove-domain is a full touch target', async ({ page, loginAs }) => {
    await loginAs({ netId: 'f007ca3' });
    await page.goto('/portal/apply', { waitUntil: 'domcontentloaded' });
    const title = page.getByRole('heading', { level: 1, name: /application$/i });
    await expect(title).toBeVisible({ timeout: 60_000 });
    const status = title.locator('xpath=../following-sibling::div[1]');
    const [titleBox, statusBox] = [await title.boundingBox(), await status.boundingBox()];
    const below = statusBox!.y >= titleBox!.y + titleBox!.height - 1;
    const beside = statusBox!.x >= titleBox!.x + titleBox!.width - 1;
    expect(below || beside).toBe(true);
    await assertNoHorizontalOverflow(page, { label: '/portal/apply' });

    // The last selected domain can't be removed, so add a second one first.
    await page.getByRole('button', { name: 'Design', exact: true }).click();
    const remove = page.locator('button[aria-label="Remove Design"]');
    await expect(remove).toBeVisible({ timeout: 30_000 });
    await expectTouchTarget(remove, 40, 'Remove domain');
    await remove.click();
    await expect(remove).toHaveCount(0, { timeout: 30_000 });
  });
});
