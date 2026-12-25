import { test, expect, dismissFirstRunPrompts } from './fixtures';
import type { Page, Locator } from '@playwright/test';
import { setFeatureFlag } from './helpers';
import { mintUploadKey } from '../app/lib/upload-keys';

// E2E tests for the Finder/Google-Drive-style Drive hub.
//
// Model after the redesign — you browse ONE location at a time:
//   - Drive root lists the "drives" as folder rows: drive-scope-<id>
//     ("mine" = My Drive, "lab" = Lab, "core" = Core, projects). Double-click a
//     row (or deep-link ?scope=<id>) to enter it.
//   - Location is URL state: /drive?scope=<id>&folder=<pageId>. No params = root.
//   - Breadcrumb bar: data-testid="drive-breadcrumb" with crumbs
//     drive-crumb-scope / drive-crumb-<folderId>. Under the redesign the trail
//     starts at the scope: the page's own <h1>Drive</h1> is the root, so there
//     is no drive-crumb-root button repeating the word beneath it — and the
//     scope crumb itself only appears once you are inside a folder, where it
//     is the way back up. At a drive's top level the trail is empty.
//   - Search box: data-testid="drive-search" (client-side, across all drives);
//     results container drive-search-results, hit rows drive-search-hit-<id>.
//   - Type filter: a Select dropdown (data-testid="drive-filter"); options
//     All / Documents / Files / Forms / Agreements set the ?type= param.
//   - Contextual New ▾ menu (only inside a drive): drive-new-menu-<scopeId> with
//     drive-new-doc-<scopeId> / drive-new-folder-<scopeId> / drive-new-upload-
//     <scopeId> and drive-new-form; Core adds drive-new-agreement, Lab adds
//     drive-new-template. At the drive root the pill is still on the toolbar,
//     greyed out, as drive-new-menu-disabled.
//   - Trash is a page at /drive?scope=trash, and Templates one at
//     /drive/templates; the page's ⋯ menu links to both.
//   - The listing carries its own header: back/forward (drive-history, with
//     drive-back / drive-forward), the breadcrumb, the view toggle and search.
//   - Listing rows: drive-item-<type>-<id> (doc / file / form / folder). Single
//     click selects, double click opens (folder → navigate in; leaf → editor).
//   - Row actions menu: drive-item-actions-<id> (Rename / Move to… / Delete).
//
// The Drive is the app's only document/forms surface — the old /documents and
// /forms hubs have been removed.

const DRIVE_USER = 'admin@dali.dartmouth.edu';

test.describe.configure({ mode: 'serial' });

test.describe('Drive hub', () => {
  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: DRIVE_USER });
  });

  // ── Test A: root lists the drives + filter chips + breadcrumb; no root New ──
  test('(A) Drive root lists drives with breadcrumb + filter chips; no New menu at root; every member has Drive nav', async ({
    page,
  }) => {
    await page.goto('/drive');
    await page.waitForLoadState('networkidle');

    // The browser surface is present, and the page names the location you are
    // at. That name is the redesign's root affordance — the breadcrumb opens at
    // the scope once you enter one, and carries no root crumb of its own.
    await expect(page.getByTestId('drive-browser')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Drive', level: 1 })).toBeVisible();

    // The drives are listed as rows (My Drive + Lab always; Core for Core users).
    await expect(page.getByTestId('drive-scope-mine')).toBeVisible();
    await expect(page.getByTestId('drive-scope-lab')).toBeVisible();

    // Type filter control (Select dropdown) + view toolbar controls.
    await expect(page.getByTestId('drive-filter')).toBeVisible();
    await expect(page.getByTestId('drive-view-list')).toBeVisible();
    await expect(page.getByTestId('drive-view-grid')).toBeVisible();

    // No contextual New menu at the Drive root — you pick a drive first.
    await expect(page.getByTestId('drive-new-menu-lab')).toHaveCount(0);

    // ── A member with no special roles still gets the Drive ─────────────────
    const reviewerCtx = await page.context().browser()!.newContext();
    const reviewerPage = await reviewerCtx.newPage();
    const baseURL = page.url().replace(/\/drive.*/, '');
    await dismissFirstRunPrompts(reviewerCtx, baseURL);

    await reviewerPage.goto(`${baseURL}/dev-login-as?daliEmail=reviewer1@dali.dartmouth.edu`);
    await reviewerPage.waitForLoadState('networkidle');
    await reviewerPage.goto(`${baseURL}/`);
    await reviewerPage.waitForLoadState('networkidle');

    await expect(
      reviewerPage.locator('aside').getByRole('button', { name: 'Drive' }),
    ).toBeVisible();

    await reviewerCtx.close();
  });

  // ── Test B: enter a drive (deep-link) → New menu + doc listed ───────────────
  test('(B) Entering the Lab drive shows the contextual New menu, breadcrumb, and lists a doc', async ({
    page,
  }) => {
    const docTitle = `E2E drive doc ${Date.now()}`;
    const createRes = await page.request.post('/api/lab-documents', {
      data: { title: docTitle, kind: 'FreeForm' },
    });
    expect(createRes.ok(), `Create lab doc failed: ${await createRes.text()}`).toBe(true);
    const { id: docId } = await createRes.json() as { id: string };

    await page.goto('/drive?scope=lab');
    await page.waitForLoadState('networkidle');

    // The contextual New menu is present. No crumb assertion here: at a
    // drive's top level the redesign's trail is empty (the h1 is the root and
    // the scope crumb would only lead back to this very page) — test C covers
    // the crumb where it does navigate, one level down.
    await expect(page.getByTestId('drive-new-menu-lab')).toBeVisible();

    // Opening the New menu shows the Lab items.
    await page.getByTestId('drive-new-menu-lab').click();
    await expect(page.getByTestId('drive-new-doc-lab')).toBeVisible();
    await expect(page.getByTestId('drive-new-folder-lab')).toBeVisible();
    await expect(page.getByTestId('drive-new-form')).toBeVisible();
    await expect(page.getByTestId('drive-new-template')).toBeVisible();
    await expect(page.getByTestId('drive-new-upload-lab')).toBeVisible();
    await page.keyboard.press('Escape');

    // The doc is listed at the Lab top level.
    await expect(page.getByTestId(`drive-item-doc-${docId}`)).toBeVisible();
  });

  // ── Test C: double-click a drive, then navigate into a folder ───────────────
  test('(C) Double-click into Lab, then into a folder shows the nested doc + breadcrumb', async ({
    page,
  }) => {
    const stamp = Date.now();
    const folderRes = await page.request.post('/api/lab-documents', {
      data: { title: `E2E folder ${stamp}`, kind: 'Folder' },
    });
    expect(folderRes.ok(), `Create folder failed: ${await folderRes.text()}`).toBe(true);
    const { id: folderId } = await folderRes.json() as { id: string };

    const docRes = await page.request.post('/api/lab-documents', {
      data: { title: `E2E nested doc ${stamp}`, kind: 'FreeForm' },
    });
    expect(docRes.ok(), `Create doc failed: ${await docRes.text()}`).toBe(true);
    const { id: docId } = await docRes.json() as { id: string };

    const moveRes = await page.request.post(`/api/pages/${docId}/move`, {
      data: { parentPageId: folderId },
    });
    expect(moveRes.ok(), `Move failed: ${await moveRes.text()}`).toBe(true);

    // From the root, double-click the Lab drive to enter it.
    await page.goto('/drive');
    await page.waitForLoadState('networkidle');
    await page.getByTestId('drive-scope-lab').dblclick();

    // The folder row is visible at the Lab top level; the nested doc is not.
    await expect(page.getByTestId(`drive-item-folder-${folderId}`)).toBeVisible();
    await expect(page.getByTestId(`drive-item-doc-${docId}`)).toHaveCount(0);

    // Double-click the folder to navigate into it.
    await page.getByTestId(`drive-item-folder-${folderId}`).dblclick();

    // Now the nested doc shows and the breadcrumb has the folder crumb.
    await expect(page.getByTestId(`drive-item-doc-${docId}`)).toBeVisible();
    await expect(page.getByTestId(`drive-crumb-${folderId}`)).toBeVisible();

    // Breadcrumb up: clicking the scope crumb returns to the Lab top level.
    await page.getByTestId('drive-crumb-scope').click();
    await expect(page.getByTestId(`drive-item-folder-${folderId}`)).toBeVisible();
  });

  // ── Test D: in-drive search finds a doc across drives ───────────────────────
  test('(D) Search filters to matching items with their path', async ({ page }) => {
    const stamp = Date.now();
    const title = `E2E searchable ${stamp}`;
    const docRes = await page.request.post('/api/lab-documents', {
      data: { title, kind: 'FreeForm' },
    });
    expect(docRes.ok(), `Create doc failed: ${await docRes.text()}`).toBe(true);
    const { id: docId } = await docRes.json() as { id: string };

    await page.goto('/drive');
    await page.waitForLoadState('networkidle');

    // Nothing is loaded at the drive list: the server's title match names the
    // drive and the browser loads it before the hit can be drawn.
    await page.getByTestId('drive-search').fill(`searchable ${stamp}`);
    await expect(page.getByTestId('drive-search-results')).toBeVisible();
    await expect(page.getByTestId(`drive-search-hit-${docId}`)).toBeVisible({ timeout: 15_000 });

    // Clearing search returns to the drives listing.
    await page.getByTestId('drive-search').fill('');
    await expect(page.getByTestId('drive-scope-lab')).toBeVisible();
  });

  // ── Test E: type filter narrows the listing ─────────────────────────────────
  //
  // Drives the filter via the ?type= param (the source of truth the Select
  // writes to) so the assertion is deterministic — the Select's own dropdown
  // interaction isn't re-tested here (its presence is covered in Test A).
  test('(E) Forms filter hides docs; Documents filter shows them', async ({ page }) => {
    const stamp = Date.now();
    const docRes = await page.request.post('/api/lab-documents', {
      data: { title: `E2E filter doc ${stamp}`, kind: 'FreeForm' },
    });
    expect(docRes.ok(), `Create doc failed: ${await docRes.text()}`).toBe(true);
    const { id: docId } = await docRes.json() as { id: string };

    // Forms filter: the doc is hidden.
    await page.goto('/drive?scope=lab&type=form');
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('drive-browser')).toBeVisible();
    await expect(page.getByTestId(`drive-item-doc-${docId}`)).toHaveCount(0);

    // Documents filter: the doc is shown.
    await page.goto('/drive?scope=lab&type=doc');
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId(`drive-item-doc-${docId}`)).toBeVisible();
  });

  // ── Test F: row "⋯" menu renames a doc ──────────────────────────────────────
  test('(F) Row actions menu renames a document', async ({ page }) => {
    const stamp = Date.now();
    const createRes = await page.request.post('/api/lab-documents', {
      data: { title: `E2E rename src ${stamp}`, kind: 'FreeForm' },
    });
    expect(createRes.ok(), `Create doc failed: ${await createRes.text()}`).toBe(true);
    const { id: docId } = await createRes.json() as { id: string };

    await page.goto('/drive?scope=lab');
    await page.waitForLoadState('networkidle');

    const row = page.getByTestId(`drive-item-doc-${docId}`);
    await expect(row).toBeVisible();
    await row.hover();
    await page.getByTestId(`drive-item-actions-${docId}`).click();

    await page.getByRole('menuitem', { name: 'Rename' }).click();
    const input = page.getByTestId('drive-rename').locator('input');
    await expect(input).toBeVisible();
    const newTitle = `E2E renamed ${stamp}`;
    await input.fill(newTitle);
    await input.press('Enter');

    await expect(page.getByTestId(`drive-item-doc-${docId}`).getByText(newTitle)).toBeVisible();
  });

  // ── Test G: My Drive create opens the new document ──────────────────────────
  test('(G) My Drive scope creates an Untitled document and opens it without a naming prompt', async ({ page }) => {
    await page.goto('/drive?scope=mine');
    await page.waitForLoadState('networkidle');

    await page.getByTestId('drive-new-menu-mine').click();
    await expect(page.getByTestId('drive-new-upload-mine')).toBeVisible();
    await page.getByTestId('drive-new-doc-mine').click();

    await page.waitForURL(/\/documents\//, { timeout: 15_000 });
    await expect(page.locator('[role="dialog"] input[type="text"]')).toHaveCount(0);
  });

  // ── Test G2: a new folder is named in place ─────────────────────────────────
  test('(G2) New folder creates "New folder" and starts renaming it in the row', async ({ page }) => {
    const stamp = Date.now();
    await page.goto('/drive?scope=mine');
    await page.waitForLoadState('networkidle');

    await page.getByTestId('drive-new-menu-mine').click();
    await page.getByTestId('drive-new-folder-mine').click();

    const input = page.getByTestId('drive-rename').locator('input');
    await expect(input).toBeVisible();
    await expect(input).toHaveValue(/^New folder/);
    await input.fill(`My folder ${stamp}`);
    await input.press('Enter');
    await expect(page.getByText(`My folder ${stamp}`).first()).toBeVisible();
  });

  // ── Test H: Core drive auto-provisions for Core members ─────────────────────
  test('(H) Core drive is listed at root for a Core member and accepts a new doc', async ({ page }) => {
    await page.goto('/drive');
    await page.waitForLoadState('networkidle');

    // Core drive row is present at the root for the Core admin.
    await expect(page.getByTestId('drive-scope-core')).toBeVisible();

    // Enter it and create a doc via its own New menu.
    await page.goto('/drive?scope=core');
    await page.waitForLoadState('networkidle');
    await page.getByTestId('drive-new-menu-core').click();
    await expect(page.getByTestId('drive-new-upload-core')).toBeVisible();
    await page.getByTestId('drive-new-doc-core').click();

    await page.waitForURL(/\/documents\//, { timeout: 15_000 });
  });

  // ── Test I: New→Agreement (Core) ─────────────────────────────────────────────
  test('(I) New→Agreement creates an agreement and navigates to /documents/agreement/', async ({
    page,
  }) => {
    await page.goto('/drive?scope=core');
    await page.waitForLoadState('networkidle');
    await page.getByTestId('drive-new-menu-core').click();
    await expect(page.getByTestId('drive-new-agreement')).toBeVisible();
    await page.getByTestId('drive-new-agreement').click();

    // A naming prompt now precedes creation (consistent with New document).
    const input = page.locator('[role="dialog"] input[type="text"]');
    await input.waitFor();
    await input.fill(`E2E agreement ${Date.now()}`);

    await Promise.all([
      page.waitForURL(/\/documents\/agreement\//, { timeout: 10_000 }),
      page.getByRole('button', { name: 'Create' }).click(),
    ]);
    expect(page.url()).toMatch(/\/documents\/agreement\//);
  });

  // ── Test J: real dnd-kit drag moves a doc into a folder ──────────────────────
  test('(J) Dragging a doc into a folder persists the move', async ({ page }) => {
    const stamp = Date.now();
    // A decoy folder that sorts ahead of the target: the folder band lays tiles
    // side by side, and a drop must land in the tile under the pointer rather
    // than the first tile the dragged row overlaps.
    const decoyRes = await page.request.post('/api/lab-documents', {
      data: { title: `E2E drag folder ${stamp} a decoy`, kind: 'Folder' },
    });
    expect(decoyRes.ok(), `Create decoy folder failed: ${await decoyRes.text()}`).toBe(true);
    const folderRes = await page.request.post('/api/lab-documents', {
      data: { title: `E2E drag folder ${stamp} b target`, kind: 'Folder' },
    });
    expect(folderRes.ok(), `Create folder failed: ${await folderRes.text()}`).toBe(true);
    const { id: folderId } = await folderRes.json() as { id: string };

    const docRes = await page.request.post('/api/lab-documents', {
      data: { title: `E2E drag doc ${stamp}`, kind: 'FreeForm' },
    });
    expect(docRes.ok(), `Create doc failed: ${await docRes.text()}`).toBe(true);
    const { id: docId } = await docRes.json() as { id: string };

    // The folder band and the doc row both have to be on screen for one drag,
    // and earlier attempts leave their rows in this listing.
    await page.setViewportSize({ width: 1280, height: 1800 });
    await page.goto('/drive?scope=lab');
    await page.waitForLoadState('networkidle');

    const docRow = page.getByTestId(`drive-item-doc-${docId}`);
    const folderRow = page.getByTestId(`drive-item-folder-${folderId}`);
    await expect(docRow).toBeVisible();
    await expect(folderRow).toBeVisible();

    // Wait for the response, not the request: waitForRequest resolves the
    // moment the POST is issued, and the page.goto below then navigates away
    // and can abort it in flight, losing the move. Assert it succeeded too, so
    // a rejected move reports as a rejected move instead of a missing row three
    // lines later.
    const movePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/drive/move') &&
        res.request().method() === 'POST',
    );

    await dragHandleTo(page, docRow, folderRow);
    const moveRes = await movePromise;
    expect(moveRes.ok(), `Move failed: ${await moveRes.text()}`).toBe(true);

    // The doc leaves the Lab top level (now inside the folder). Navigate in.
    await page.goto('/drive');
    await page.waitForLoadState('networkidle');
    await page.getByTestId('drive-scope-lab').dblclick();
    await page.getByTestId(`drive-item-folder-${folderId}`).dblclick();
    await expect(page.getByTestId(`drive-item-doc-${docId}`)).toBeVisible();
  });

  // ── Test K: multi-select shows the bulk action bar ───────────────────────────
  test('(K) Ctrl/Cmd-clicking two rows shows the bulk action bar', async ({ page }) => {
    const stamp = Date.now();
    const a = await page.request.post('/api/lab-documents', { data: { title: `E2E bulk a ${stamp}`, kind: 'FreeForm' } });
    const b = await page.request.post('/api/lab-documents', { data: { title: `E2E bulk b ${stamp}`, kind: 'FreeForm' } });
    expect(a.ok() && b.ok(), 'create docs failed').toBe(true);
    const { id: idA } = await a.json() as { id: string };
    const { id: idB } = await b.json() as { id: string };

    await page.goto('/drive?scope=lab');
    await page.waitForLoadState('networkidle');

    await page.getByTestId(`drive-item-doc-${idA}`).click({ modifiers: ['ControlOrMeta'] });
    await page.getByTestId(`drive-item-doc-${idB}`).click({ modifiers: ['ControlOrMeta'] });

    const bar = page.getByTestId('drive-bulk-bar');
    await expect(bar).toBeVisible();
    await expect(bar.getByText('2 selected')).toBeVisible();
  });

  // ── Test L: view toggle switches list/grid + sort header present ─────────────
  test('(L) Grid/list view toggle works and sortable column header is present', async ({ page }) => {
    const stamp = Date.now();
    const res = await page.request.post('/api/lab-documents', { data: { title: `E2E view ${stamp}`, kind: 'FreeForm' } });
    expect(res.ok(), 'create doc failed').toBe(true);

    await page.goto('/drive?scope=lab');
    await page.waitForLoadState('networkidle');

    // List view is default → the sortable Name header is present.
    await expect(page.getByTestId('drive-sort-name')).toBeVisible();

    // Switch to grid: the grid toggle becomes pressed and the column header goes away.
    await page.getByTestId('drive-view-grid').click();
    await expect(page.getByTestId('drive-view-grid')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('drive-sort-name')).toHaveCount(0);

    // Back to list.
    await page.getByTestId('drive-view-list').click();
    await expect(page.getByTestId('drive-sort-name')).toBeVisible();
  });

  // ── Test M: the action strip stays out of the way ────────────────────────────
  // The strip carries selection actions only: with nothing selected it renders
  // nothing and takes no room over the listing. The details rail is gone, so no
  // toggle sits on the toolbar.
  test('(M) Action strip is absent at rest and the details rail is gone', async ({ page }) => {
    await page.goto('/drive?scope=lab');
    await page.waitForLoadState('networkidle');

    // Nothing selected → neither the strip nor the bulk bar is on the page.
    await expect(page.getByTestId('drive-action-strip')).toHaveCount(0);
    await expect(page.getByTestId('drive-bulk-bar')).toHaveCount(0);

    await expect(page.getByTestId('drive-details-toggle')).toHaveCount(0);
    await expect(page.getByTestId('drive-details-pane')).toHaveCount(0);
  });

  // ── Test N: a doc moved across drives lands in the destination drive ─────────
  test('(N) Moving a My Drive note to the Lab top level shows it in Lab and not in My Drive', async ({ page }) => {
    const stamp = Date.now();
    const createRes = await page.request.post('/api/notes', {
      form: { intent: 'create', title: `E2E cross-drive doc ${stamp}`, isFolder: 'false' },
    });
    expect(createRes.ok(), `Create note failed: ${await createRes.text()}`).toBe(true);
    const { id: docId } = await createRes.json() as { id: string };

    const moveRes = await page.request.post('/api/drive/move', {
      data: {
        itemType: 'page',
        itemId: docId,
        destFolderPageId: null,
        destDrive: { workspaceType: 'Lab', workspaceId: null },
      },
    });
    expect(moveRes.ok(), `Move failed: ${await moveRes.text()}`).toBe(true);
    expect(((await moveRes.json()) as { moved: { workspaceChanged: boolean } }).moved.workspaceChanged).toBe(true);

    await page.goto('/drive?scope=lab');
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId(`drive-item-doc-${docId}`)).toBeVisible();

    await page.goto('/drive?scope=mine');
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId(`drive-item-doc-${docId}`)).toHaveCount(0);
  });

  // ── Test O: a file moved across drives is listed by the destination ──────────
  test('(O) Moving a My Drive file into a Lab folder shows it in that folder', async ({ page }) => {
    const stamp = Date.now();
    const folderRes = await page.request.post('/api/lab-documents', {
      data: { title: `E2E file target ${stamp}`, kind: 'Folder' },
    });
    expect(folderRes.ok(), `Create folder failed: ${await folderRes.text()}`).toBe(true);
    const { id: folderId } = await folderRes.json() as { id: string };

    const sessionRes = await page.request.get('/api/auth/get-session');
    const { user } = await sessionRes.json() as { user: { id: string } };
    const fileRes = await page.request.post('/api/drive/files', {
      data: {
        s3Key: mintUploadKey('drive-files', `e2e-${stamp}.txt`, user.id),
        title: `e2e-${stamp}.txt`,
        fileName: `e2e-${stamp}.txt`,
        contentType: 'text/plain',
        sizeBytes: 1,
        scope: { kind: 'Member' },
      },
    });
    expect(fileRes.status(), `Register file failed: ${await fileRes.text()}`).toBe(201);
    const { id: fileId } = await fileRes.json() as { id: string };

    const moveRes = await page.request.post('/api/drive/move', {
      data: { itemType: 'file', itemId: fileId, destFolderPageId: folderId },
    });
    expect(moveRes.ok(), `Move failed: ${await moveRes.text()}`).toBe(true);

    await page.goto(`/drive?scope=lab&folder=${folderId}`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId(`drive-item-file-${fileId}`)).toBeVisible();

    await page.goto('/drive?scope=mine');
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId(`drive-item-file-${fileId}`)).toHaveCount(0);
  });

  // ── Test P: trashing a folder takes its contents; restoring a child brings its folder back ──
  test('(P) A folder with contents goes to Trash, and restoring a child restores the folder above it', async ({ page }) => {
    const stamp = Date.now();
    const folderRes = await page.request.post('/api/lab-documents', {
      data: { title: `E2E trash folder ${stamp}`, kind: 'Folder' },
    });
    expect(folderRes.ok(), `Create folder failed: ${await folderRes.text()}`).toBe(true);
    const { id: folderId } = await folderRes.json() as { id: string };
    const childRes = await page.request.post('/api/lab-documents', {
      data: { title: `E2E trash child ${stamp}`, kind: 'FreeForm', parentPageId: folderId },
    });
    expect(childRes.ok(), `Create child failed: ${await childRes.text()}`).toBe(true);
    const { id: childId } = await childRes.json() as { id: string };

    const trashRes = await page.request.post('/api/drive/items', {
      data: { action: 'trash', item: { type: 'page', id: folderId } },
    });
    expect(trashRes.ok(), `Trashing a folder with contents failed: ${await trashRes.text()}`).toBe(true);

    await page.goto('/drive?scope=lab');
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId(`drive-item-folder-${folderId}`)).toHaveCount(0);

    const restoreRes = await page.request.post('/api/drive/trash', {
      form: { intent: 'restore', type: 'doc', id: childId },
    });
    expect(restoreRes.ok(), `Restore failed: ${await restoreRes.text()}`).toBe(true);
    const outcome = (await restoreRes.json()) as { restoredFolders: number; rehomedTo: unknown };
    expect(outcome.restoredFolders).toBe(1);
    expect(outcome.rehomedTo).toBeNull();

    await page.goto('/drive?scope=lab');
    await page.waitForLoadState('networkidle');
    await page.getByTestId(`drive-item-folder-${folderId}`).dblclick();
    await expect(page.getByTestId(`drive-item-doc-${childId}`)).toBeVisible();
  });
});

test.describe('Drive loads one drive at a time', () => {
  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: DRIVE_USER });
  });

  test('(Q) The drive list loads no contents; opening a drive fetches only that drive', async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem('dali_drive_view', 'columns'));
    const scopeRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/drive/scope')) scopeRequests.push(new URL(req.url()).searchParams.get('scope') ?? '');
    });

    await page.goto('/drive');
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('drive-scope-lab')).toBeVisible();
    expect(scopeRequests).toEqual([]);

    await page.getByTestId('drive-scope-lab').dblclick();
    await expect(page.getByTestId('drive-col-1')).toBeVisible();
    await expect.poll(() => scopeRequests).toEqual(['lab']);

    await page.getByTestId('drive-title-root').click();
    await page.getByTestId('drive-scope-lab').dblclick();
    await expect(page.getByTestId('drive-col-1')).toBeVisible();
    expect(scopeRequests).toEqual(['lab']);
  });

  test('(R) A deep link into a drive that is not first loads with the loader, with no extra fetch', async ({ page }) => {
    const scopeRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/drive/scope')) scopeRequests.push(req.url());
    });
    await page.goto('/drive?scope=mine');
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('drive-new-menu-mine')).toBeVisible();
    expect(scopeRequests).toEqual([]);
  });

  test('(S) Trash shows items deleted together as one row and says when they are deleted for good', async ({ page }) => {
    const stamp = Date.now();
    const title = `E2E trash group ${stamp}`;
    const folderRes = await page.request.post('/api/lab-documents', { data: { title, kind: 'Folder' } });
    expect(folderRes.ok(), `Create folder failed: ${await folderRes.text()}`).toBe(true);
    const { id: folderId } = await folderRes.json() as { id: string };
    const childRes = await page.request.post('/api/lab-documents', {
      data: { title: `E2E trash group child ${stamp}`, kind: 'FreeForm', parentPageId: folderId },
    });
    expect(childRes.ok(), `Create child failed: ${await childRes.text()}`).toBe(true);
    const trashRes = await page.request.post('/api/drive/items', {
      data: { action: 'trash', item: { type: 'page', id: folderId } },
    });
    expect(trashRes.ok(), `Trash failed: ${await trashRes.text()}`).toBe(true);

    await page.goto('/drive');
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Trash' }).click();
    await expect(page).toHaveURL(/scope=trash/);

    await expect(page.getByText(`${title} and 1 item inside`)).toBeVisible();
    await expect(page.getByText(`E2E trash group child ${stamp}`)).toHaveCount(0);
    await expect(page.getByTestId('trash-empty')).toBeEnabled();
  });
});

// ── Drag helper (adapted from kanban-drag.spec.ts) ────────────────────────────
// With the `drive-spaces` flag forced on: a spaces column inside the Drive page, Home as the
// landing page, space pages with a header and who-can-see column, and Past.
test.describe('Drive spaces (flag on)', () => {
  test.beforeAll(async () => {
    await setFeatureFlag('drive-spaces', true);
  });

  test.afterAll(async () => {
    await setFeatureFlag('drive-spaces', false);
  });

  test.beforeEach(async ({ loginAs }) => {
    await loginAs({ daliEmail: DRIVE_USER });
  });

  test('(S1) opens on Home with the spaces column beside it, and Core is shown to an admin', async ({ page }) => {
    await expect(async () => {
      await page.goto('/drive');
      await expect(page.getByTestId('drive-spaces-column')).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    await expect(page.getByTestId('drive-home')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
    await expect(page.getByTestId('drive-space-home')).toHaveAttribute('aria-current', 'page');
    for (const id of ['drive-space-mine', 'drive-space-lab', 'drive-space-core', 'drive-space-all-projects', 'drive-space-past', 'drive-space-trash']) {
      await expect(page.getByTestId(id)).toBeVisible();
    }
    // The Core tag is a lock icon now, named through aria-label rather than visible text.
    await expect(page.getByTestId('drive-space-core-tag')).toHaveAttribute('aria-label', 'Core only');
  });

  test('(S1) a space page says who it is for, with Owner and Who can see it columns, and the New menu', async ({ page }) => {
    await page.goto('/drive');
    await page.getByTestId('drive-space-lab').click();
    await expect(page).toHaveURL(/scope=lab/);
    await expect(page.getByTestId('space-title')).toHaveText('Lab');
    await expect(page.getByTestId('space-subtitle')).toHaveText('Everyone in the lab');
    await expect(page.getByTestId('drive-new-menu-lab')).toBeVisible();
    await expect(page.getByTestId('space-info-card')).toHaveCount(0);
    await expect(page.getByTestId('drive-list-header')).toContainText('Who can see it');
    await expect(page.getByTestId('drive-list-header')).toContainText('Owner');
  });

  test('(S1) a deep link keeps working, and no scope means Home', async ({ page }) => {
    await page.goto('/drive?scope=mine');
    await expect(page.getByTestId('space-title')).toHaveText('My Drive');
    await expect(page.getByTestId('space-subtitle')).toHaveText('Only you');
    await page.getByTestId('drive-space-home').click();
    await expect(page).not.toHaveURL(/scope=/);
    await expect(page.getByTestId('drive-home')).toBeVisible();
  });

  test('(S6) Home has search with filters, and personal sections only', async ({ page }) => {
    await page.goto('/drive');
    await expect(page.getByRole('searchbox', { name: 'Search everything in Drive' })).toBeVisible();
    await page.getByTestId('home-filters').getByRole('button', { name: 'Filter' }).click();
    await expect(page.locator('[data-column]')).toHaveText(['Type', 'Space', 'Owner', 'Modified']);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('home-recents')).toBeVisible();
    await expect(page.getByTestId('home-favorites')).toBeVisible();
  });

  test('(S7) Past explains itself and offers its filters', async ({ page }) => {
    await page.goto('/drive');
    await page.getByTestId('drive-space-past').click();
    await expect(page).toHaveURL(/scope=past/);
    await expect(page.getByRole('heading', { name: 'Past', level: 1 })).toBeVisible();
    await expect(page.getByTestId('drive-past')).toContainText('nothing can be edited');
    await page.getByTestId('past-filters').getByRole('button', { name: 'Filter' }).click();
    await expect(page.locator('[data-column]')).toHaveText(['Term', 'Kind', 'Membership']);
  });

  test('Trash opens from the column', async ({ page }) => {
    await page.goto('/drive');
    await page.waitForLoadState('networkidle');
    await page.getByTestId('drive-space-trash').click();
    await expect(page).toHaveURL(/scope=trash/);
    await expect(page.getByTestId('drive-trash')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('drive-trash')).toBeVisible();
    await expect(page.getByTestId('drive-space-trash')).toHaveAttribute('aria-current', 'page');
  });

  test('Copy to is in an item menu', async ({ page }) => {
    await page.goto('/drive?scope=lab');
    await page.waitForLoadState('networkidle');
    const row = page.locator('[data-testid^="drive-item-doc-"]').first();
    test.skip((await row.count()) === 0, 'the seeded lab drive has no document');
    await row.click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Copy to…' })).toBeVisible();
  });
});

async function dragHandleTo(page: Page, handle: Locator, target: Locator) {
  // The folder band scrolls sideways, so the target may sit past the right
  // edge; bring it in first, then the handle, so both boxes are on screen.
  await target.scrollIntoViewIfNeeded();
  await handle.scrollIntoViewIfNeeded();

  const handleBox = await handle.boundingBox();
  const targetBox = await target.boundingBox();
  const viewport = page.viewportSize();
  if (!handleBox || !targetBox || !viewport) {
    throw new Error('dragHandleTo: missing bounding box');
  }

  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  const dropPoint = (box: { x: number; y: number; width: number; height: number }) => ({
    x: box.x + box.width / 2,
    y: Math.min(
      Math.max(box.y + 8, startY),
      Math.min(box.y + box.height - 8, viewport.height - 8),
    ),
  });
  const end = dropPoint(targetBox);
  // Activation nudges head toward the target: nudging away pushes a handle
  // that sits at the viewport edge further into dnd-kit's auto-scroll zone.
  const dx = Math.sign(end.x - startX) || 1;
  const dy = Math.sign(end.y - startY) || 1;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 4 * dx, startY + 4 * dy, { steps: 3 });
  await page.mouse.move(startX + 12 * dx, startY + 12 * dy, { steps: 5 });
  await page.mouse.move(end.x, end.y, { steps: 15 });
  // dnd-kit auto-scrolls while the pointer sits near a viewport edge, which
  // moves the target under a point measured before the drag. Re-measure and
  // settle on where the target is now before releasing.
  const settledBox = await target.boundingBox();
  if (!settledBox) throw new Error('dragHandleTo: target left the page mid-drag');
  const settled = dropPoint(settledBox);
  await page.mouse.move(settled.x, settled.y, { steps: 5 });
  await page.mouse.up();
}
