import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import {
  PROJECT_ID,
  MEMBER_A,
  MEMBER_B,
  OUTSIDER,
  stamp,
  addMembers,
  removeMembers,
  cleanupTagged,
  taskRow,
} from './projects.helpers';

// The project workspace: epic -> story -> task, then the things that depend on
// it (assignment, comments, the default deadline, who may write). Epics and
// stories are created through the API; tasks are read and edited in the side
// panel. Every row carries TAG so afterAll can remove exactly what this
// run made on the shared database.

const TAG = stamp();
const EPIC = `E2E epic ${TAG}`;
const STORY = `E2E story ${TAG}`;
const TASK = `E2E task ${TAG}`;
const URL = `/projects/${PROJECT_ID}`;

let assignmentIds: string[] = [];

test.beforeAll(async () => {
  assignmentIds = await addMembers([MEMBER_A.email, MEMBER_B.email]);
});

test.afterAll(async () => {
  await cleanupTagged(TAG);
  await removeMembers(assignmentIds);
});

async function openProject(page: Page) {
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-testid="board-column"]').first()).toBeVisible();
  // networkidle never settles on this page (live streams), so wait for React to
  // attach to the board instead: clicking before that submits plain HTML forms.
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="board-column"]');
    return !!el && Object.keys(el).some((k) => k.startsWith('__reactFiber'));
  });
}

async function openTask(page: Page, id: string) {
  await page.goto(`${URL}?tab=progress&side=task:${id}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-panel-body="task"]')).toBeVisible();
}

test.describe.configure({ mode: 'serial', timeout: 150_000 });

test.describe('Projects: epics, stories and tasks', () => {
  test('a project member builds epic -> story -> task and the nesting survives a reload', async ({
    page,
    loginAs,
  }) => {
    await loginAs({ daliEmail: MEMBER_A.email });

    const epic = await page.request.post(`/api/projects/${PROJECT_ID}/epics`, { data: { title: EPIC } });
    expect(epic.ok()).toBe(true);
    const { id: epicId } = (await epic.json()) as { id: string };
    const story = await page.request.post(`/api/epics/${epicId}/stories`, { data: { title: STORY } });
    expect(story.ok()).toBe(true);
    const { id: storyId } = (await story.json()) as { id: string };
    const created = await page.request.post(`/api/projects/${PROJECT_ID}/tasks`, {
      data: { title: TASK, status: 'Todo', dueAt: new Date(Date.now() + 2 * 86_400_000).toISOString(), storyId, epicId },
    });
    expect(created.ok()).toBe(true);

    const rows = await taskRow(TASK);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.storyTitle).toBe(STORY);
    expect(rows[0]!.epicTitle).toBe(EPIC);
    expect(rows[0]!.status).toBe('Todo');

    await openTask(page, rows[0]!.id);
    await expect(page.locator('[data-panel-body="task"]').getByText(STORY)).toBeVisible();
  });

  test("assigning a task puts it on the assignee's My Tasks, and a comment reaches them", async ({
    page,
    loginAs,
  }) => {
    const [{ id }] = await taskRow(TASK);
    const comment = `E2E comment ${TAG}`;

    await loginAs({ daliEmail: MEMBER_A.email });
    await openTask(page, id);
    const panel = page.locator('[data-panel-body="task"]');
    const saved = page.waitForResponse(
      (r) => r.url().includes(`/api/tasks/${id}`) && r.request().method() !== 'GET',
    );
    await panel.getByRole('combobox', { name: 'Assignees' }).click();
    await page.getByRole('option').filter({ hasText: MEMBER_B.name }).click();
    expect((await saved).ok()).toBe(true);

    await openTask(page, id);
    const commentSaved = page.waitForResponse(
      (r) => r.url().endsWith(`/api/tasks/${id}/comments`) && r.request().method() === 'POST',
    );
    const box = panel.getByLabel('Write a comment');
    const post = panel.getByRole('button', { name: 'Comment', exact: true });
    await expect(async () => {
      await box.fill(comment);
      await expect(post).toBeEnabled({ timeout: 2000 });
    }).toPass();
    await post.click();
    expect((await commentSaved).ok()).toBe(true);

    await loginAs({ daliEmail: MEMBER_B.email });
    await page.goto('/notifications', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(TASK)).toBeVisible();
    await page.getByRole('link', { name: 'Open task' }).first().click();
    await expect(page.locator('[data-panel-body="task"]').getByText(comment)).toBeVisible({ timeout: 30_000 });
  });

  test('a planned task with no deadline gets the sprint default, and Backlog stays undated', async ({
    page,
    loginAs,
  }) => {
    const title = `E2E nodue ${TAG}`;
    await loginAs({ daliEmail: MEMBER_A.email });

    const planned = await page.request.post(`/api/projects/${PROJECT_ID}/tasks`, {
      data: { title, status: 'Todo' },
    });
    expect(planned.ok()).toBe(true);
    const body = (await planned.json()) as { dueAt: string | null; dueAtDefault: boolean };
    expect(body.dueAtDefault).toBe(true);
    expect(body.dueAt).not.toBeNull();

    const backlogTitle = `${title} backlog`;
    const backlog = await page.request.post(`/api/projects/${PROJECT_ID}/tasks`, {
      data: { title: backlogTitle, status: 'Backlog' },
    });
    expect(backlog.ok()).toBe(true);
    const rows = await taskRow(backlogTitle);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe('Backlog');
    expect(rows[0]!.dueAt).toBeNull();
  });

  test('a member who is not on the project cannot create, edit or comment', async ({
    page,
    loginAs,
  }) => {
    const [{ id }] = await taskRow(TASK);
    const blocked = `E2E blocked ${TAG}`;
    await loginAs({ daliEmail: OUTSIDER.email });
    await openProject(page);

    await expect(page.locator('[data-testid="progress-card"]').filter({ hasText: TASK })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add task' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'New task' })).toHaveCount(0);

    await openTask(page, id);
    const panel = page.locator('[data-panel-body="task"]');
    await expect(panel.getByRole('textbox', { name: 'Title' })).toHaveValue(TASK);
    await expect(panel.getByRole('button', { name: 'Delete task' })).toHaveCount(0);

    const dueAt = new Date(Date.now() + 86_400_000).toISOString();
    const create = await page.request.post(`/api/projects/${PROJECT_ID}/tasks`, {
      data: { title: blocked, status: 'Todo', dueAt },
    });
    expect(create.status()).toBe(403);
    const epic = await page.request.post(`/api/projects/${PROJECT_ID}/epics`, {
      data: { title: `E2E blocked epic ${TAG}` },
    });
    expect(epic.status()).toBe(403);
    const comment = await page.request.post(`/api/tasks/${id}/comments`, {
      data: { body: `E2E blocked comment ${TAG}` },
    });
    expect(comment.status()).toBe(403);
    expect(await taskRow(blocked)).toHaveLength(0);
  });
});
