import type { Page } from '@playwright/test';
import pg from 'pg';
import { test, expect } from './fixtures';
import { createLabDoc, deleteDocs, editorOf, EDITOR_READY, openDoc, userIdByEmail } from './docs.helpers';

const OWNER = 'reviewer1@dali.dartmouth.edu';
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://dali:dali@localhost:5432/dali';
const stamp = Math.random().toString(36).slice(2, 8);
const KEEP = `Finalize the launch email ${stamp}`;
const DROP = `Draw the home page art ${stamp}`;
const LONG = `Add a button to the home page, a sentence for each project hub, and fix the member profiles ${stamp}`;
const created: string[] = [];
const recordings: string[] = [];

async function withDb<T>(run: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client(DATABASE_URL);
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

async function addEnhancedRecording(pageId: string, userId: string, texts: string[]) {
  const notes = {
    plan: { blocks: [], actionItems: texts.map((text) => ({ text, ownerName: null, ownerUserId: null, due: null })) },
    verified: { droppedCites: 0, droppedBlocks: 0, unmatchedOwners: 0 },
    snapshotAt: new Date().toISOString(),
    snapshot: [],
  };
  const id = `e2e-rec-${stamp}-${recordings.length}`;
  recordings.push(id);
  await withDb((c) =>
    c.query(
      `INSERT INTO "MeetingRecording" (id, "documentName", "userId", status, notes, "enhancedAt", "insertedAt", "finalizedAt", "updatedAt")
       VALUES ($1, $2, $3, 'Done', $4, now(), now(), now(), now())`,
      [id, `doc:${pageId}:body`, userId, JSON.stringify(notes)],
    ),
  );
}

async function openNoteWithTasks(page: Page, title: string, texts: string[]) {
  const id = await createLabDoc(page, title);
  created.push(id);
  await addEnhancedRecording(id, await userIdByEmail(OWNER), texts);
  await openDoc(page, id);
  const editor = editorOf(page);
  await expect(editor).toHaveAttribute('contenteditable', 'true', EDITOR_READY);
  await editor.click();
  await page.keyboard.type(`# Tasks\n${texts.join('\n')}`);
  return editor;
}

test.afterAll(async () => {
  await withDb(async (c) => {
    await c.query('DELETE FROM "Task" WHERE title = $1', [KEEP]);
    await c.query('DELETE FROM "MeetingRecording" WHERE id = ANY($1)', [recordings]);
  });
  await deleteDocs(created);
});

test('suggested tasks in a meeting note can be filled in, added and dismissed with the mouse', async ({ page, loginAs }) => {
  test.setTimeout(120_000);
  await loginAs({ daliEmail: OWNER });
  const editor = await openNoteWithTasks(page, `E2E note tasks ${stamp}`, [KEEP, DROP]);

  await page.getByRole('combobox', { name: `Status for ${KEEP}` }).click();
  await page.getByRole('option', { name: 'Backlog' }).click();

  await page.getByLabel(`Due date for ${KEEP}`).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('combobox', { name: `Owner for ${KEEP}` }).click();
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Escape');

  const add = page.getByRole('button', { name: `Add task: ${KEEP}` });
  await page.getByRole('combobox', { name: `Project for ${KEEP}` }).click();
  await page.getByRole('option').first().click();
  await add.click();
  await expect(add).toHaveCount(0);
  await expect
    .poll(() => withDb(async (c) => (await c.query('SELECT status FROM "Task" WHERE title = $1', [KEEP])).rows))
    .toEqual([{ status: 'Backlog' }]);

  await page.getByRole('button', { name: `Dismiss suggestion: ${DROP}` }).click();
  await expect(editor).not.toContainText(DROP);
});

test('suggested task chips sit under the task text, inside the note, at every width', async ({ page, loginAs }) => {
  test.setTimeout(120_000);
  await page.route('**/api/task-options*', (route) =>
    route.fulfill({ json: { projects: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }] } }),
  );
  await loginAs({ daliEmail: OWNER });
  const editor = await openNoteWithTasks(page, `E2E note task layout ${stamp}`, [LONG, DROP]);
  const chips = page.locator('[data-action-chips-for]');
  await expect(chips).toHaveCount(2);

  for (const { width, rows } of [{ width: 1280, rows: 1 }, { width: 390, rows: 2 }]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(async () => {
      const line = editor.locator('.bn-block-content', { hasText: LONG });
      const text = (await line.locator('.bn-inline-content').boundingBox())!;
      const block = (await line.boundingBox())!;
      const group = (await chips.first().boundingBox())!;
      expect(text.width).toBeGreaterThan(block.width * 0.9);
      expect(group.y).toBeGreaterThanOrEqual(text.y + text.height);
      expect(group.y + group.height).toBeLessThanOrEqual(block.y + block.height);
      expect(Math.round(group.height / 32)).toBe(rows);
      for (const control of await chips.first().locator('button, input').all()) {
        const box = (await control.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(block.x - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(block.x + block.width + 1);
      }
    }).toPass({ timeout: 10_000 });
  }
});
