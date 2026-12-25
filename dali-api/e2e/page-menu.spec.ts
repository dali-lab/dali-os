import pg from 'pg';
import { test, expect } from './fixtures';

const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://dali:dali@localhost:5432/dali';

async function pageId(title: string, workspaceType: string): Promise<string> {
  const client = new pg.Client(DATABASE_URL);
  await client.connect();
  try {
    const res = await client.query(`SELECT id FROM "Page" WHERE title = $1 AND "workspaceType"::text = $2 LIMIT 1`, [title, workspaceType]);
    return res.rows[0].id;
  } finally {
    await client.end();
  }
}

test('a document renames from its menu and from the palette', async ({ page, loginAs }) => {
  await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
  await page.goto(`/documents/${await pageId('Lab Handbook', 'Lab')}`);
  const more = page.getByRole('button', { name: 'More actions' });
  const rename = page.getByRole('menuitem', { name: 'Rename' });
  await expect(async () => {
    await more.click();
    await expect(rename).toBeVisible({ timeout: 1000 });
  }).toPass();
  // Playwright scrolls the page to reach a row in a menu that is still opening, which moves the row away.
  await expect(async () => {
    await more.hover();
    await page.getByRole('menuitem', { name: 'Page style' }).hover();
    await expect(page.getByRole('menuitemcheckbox', { name: 'Serif font' })).toBeVisible({ timeout: 1000 });
  }).toPass();
  await rename.click();
  const name = page.getByRole('textbox', { name: 'Page name' });
  await expect(name).toBeFocused();
  await page.keyboard.press('Escape');

  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByText('On this page')).toBeVisible();
  await page.getByRole('textbox', { name: 'Search and commands' }).fill('rename');
  await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click();
  await expect(name).toBeFocused();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('renaming a document inside a project leaves room to type', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
    await page.goto(`/documents/${await pageId('Weekly Partner Update', 'Project')}`);
    const rename = page.getByRole('menuitem', { name: 'Rename' });
    await expect(async () => {
      await page.getByRole('button', { name: 'More actions' }).tap();
      await expect(rename).toBeVisible({ timeout: 1000 });
    }).toPass();
    await rename.tap();
    const name = page.getByRole('textbox', { name: 'Page name' });
    await expect(name).toBeFocused();
    expect((await name.boundingBox())!.width).toBeGreaterThan(120);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link').first()).toBeVisible();
  });

  test('the applicant portal has the page menu too', async ({ page, loginAs }) => {
    await loginAs({ netId: 'f007ke1' });
    await page.goto('/portal');
    await expect(async () => {
      await page.getByRole('button', { name: 'More actions' }).tap();
      await expect(page.getByRole('menuitem', { name: /^Copy link/ })).toBeVisible({ timeout: 1000 });
    }).toPass();
  });
});
