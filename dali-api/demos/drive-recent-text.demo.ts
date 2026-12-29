import { createLabDoc, editorOf, EDITOR_READY, openDoc } from '../e2e/docs.helpers';
import { expect, test } from './lib/demo';

test('Recent cards show the start of a document', async ({ page, stage, loginAs }) => {
  await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
  const id = await createLabDoc(page, 'Winter scope');
  await openDoc(page, id);
  const editor = editorOf(page);
  await expect(editor).toHaveAttribute('contenteditable', 'true', EDITOR_READY);
  await stage.click(editor);
  for (const line of ['Goals for winter', 'Widgets ship first, then the map view and offline mode', 'Ask Sam about the budget', 'Move the kickoff to Tuesday']) {
    await page.keyboard.type(line, { delay: 15 });
    await page.keyboard.press('Enter');
  }

  const card = page.getByTestId(`home-recent-${id}`);
  await expect(async () => {
    await page.goto('/drive');
    await expect(card).toContainText('Move the kickoff to Tuesday', { timeout: 3000 });
  }).toPass({ timeout: 60_000 });
  await stage.moveTo(card);
  await stage.pause(1500);
});
