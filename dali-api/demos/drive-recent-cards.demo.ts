import { createLabDoc, editorOf, EDITOR_READY, openDoc } from '../e2e/docs.helpers';
import { expect, test } from './lib/demo';

test('Recent cards show the content of each item', async ({ page, stage, loginAs }) => {
  await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });

  const deck = await page.request.post('/api/lab-documents', { data: { title: 'Kickoff deck', kind: 'Slides' } });
  expect(deck.ok()).toBe(true);
  const { id: deckId } = (await deck.json()) as { id: string };
  await expect(async () => {
    await page.goto(`/slides/${deckId}`);
    await expect(page.getByRole('navigation', { name: 'Slides' })).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 30_000 });
  await stage.click(page.getByRole('button', { name: 'New slide' }).first());
  await stage.click(page.getByRole('button', { name: 'Title' }).first());
  await page.waitForTimeout(800);
  const slideTitle = page.locator('[data-slot="title"] .bn-editor').first();
  await stage.moveTo(slideTitle);
  const box = (await slideTitle.boundingBox())!;
  await page.mouse.dblclick(box.x + 30, box.y + box.height / 2);
  await page.keyboard.type('Trail Maps kickoff', { delay: 15 });
  await expect(slideTitle).toContainText('Trail Maps kickoff');
  await stage.pause(2500);

  const id = await createLabDoc(page, 'Winter scope');
  await openDoc(page, id);
  const editor = editorOf(page);
  await expect(editor).toHaveAttribute('contenteditable', 'true', EDITOR_READY);
  await stage.click(editor);
  await page.keyboard.type('## Goals for winter\nWidgets ship first, then the map view and offline mode\n- Ask Sam about the budget\nMove the kickoff to Tuesday\n', { delay: 15 });

  const card = page.getByTestId(`home-recent-${id}`);
  await expect(async () => {
    await page.goto('/drive');
    await expect(card).toContainText('Move the kickoff to Tuesday', { timeout: 3000 });
    await expect(page.getByTestId(`home-recent-${deckId}`)).toContainText('Trail Maps kickoff', { timeout: 3000 });
  }).toPass({ timeout: 60_000 });
  await stage.moveTo(card);
  await stage.pause(1500);
});
