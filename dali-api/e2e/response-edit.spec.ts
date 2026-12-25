import { test, expect } from './fixtures';
import type { Locator, Page } from '@playwright/test';
import pg from 'pg';

const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://dali:dali@localhost:5432/dali';
const SHOTS = process.env.RESPONSE_EDIT_SCREENSHOTS;

const BIDS_FORM = 'e2e-edit-bids';
const ENGS_FORM = 'e2e-edit-engs';
const MEMBER = 'e2e-edit-member';
const PROJECTS = [
  { id: 'e2e-edit-itc', name: 'ITC Faculty-student engagement tool' },
  { id: 'e2e-edit-evergreen', name: 'Evergreen' },
  { id: 'e2e-edit-simplewaiver', name: 'SimpleWaiver' },
];

type Fixture = { termId: string; bidsSubmissionId: string; engsSubmissionId: string };

async function seed(): Promise<Fixture> {
  const db = new pg.Client(DATABASE_URL);
  await db.connect();
  try {
    const q = (sql: string, params: unknown[] = []) => db.query(sql, params);
    const one = async (sql: string, params: unknown[] = []) => (await q(sql, params)).rows[0];
    for (const form of [BIDS_FORM, ENGS_FORM]) {
      await q(`DELETE FROM "FormSubmission" WHERE "formId" = $1`, [form]);
      await q(`DELETE FROM "StaffingCycleFormBinding" WHERE "formId" = $1`, [form]);
      await q(`DELETE FROM "FormVersion" WHERE "formId" = $1`, [form]);
      await q(`DELETE FROM "Form" WHERE id = $1`, [form]);
      await q(`DELETE FROM "Page" WHERE id = $1`, [form]);
    }
    await q(`DELETE FROM "StaffingPreference" WHERE "userId" = $1`, [MEMBER]);

    const term = await one(`SELECT id FROM "Term" WHERE code = '26F'`);
    const admin = await one(`SELECT id FROM "User" WHERE "daliEmail" = 'admin@dali.dartmouth.edu'`);
    const domain = await one(`SELECT id FROM "Domain" ORDER BY "displayName" LIMIT 1`);
    const cycle = await one(
      `INSERT INTO "StaffingCycle" (id, "termId", name) VALUES (gen_random_uuid()::text, $1, '26F Staffing')
       ON CONFLICT ("termId") DO UPDATE SET name = "StaffingCycle".name RETURNING id`,
      [term.id],
    );
    await q(
      `INSERT INTO "User" (id, "updatedAt", "firstName", "lastName", "daliEmail") VALUES ($1, now(), 'Bruno', 'Fixture', 'bruno.fixture@dali.dartmouth.edu')
       ON CONFLICT (id) DO NOTHING`,
      [MEMBER],
    );
    await q(
      `INSERT INTO "DALIMember" (id, "updatedAt", "userId") VALUES (gen_random_uuid()::text, now(), $1) ON CONFLICT ("userId") DO NOTHING`,
      [MEMBER],
    );
    for (const p of PROJECTS) {
      await q(`INSERT INTO "Project" (id, name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [p.id, p.name]);
      await q(`INSERT INTO "ProjectTerm" ("projectId", "termId") VALUES ($1, $2) ON CONFLICT DO NOTHING`, [p.id, term.id]);
      await q(`INSERT INTO "ProjectDomain" ("projectId", "domainId") VALUES ($1, $2) ON CONFLICT DO NOTHING`, [p.id, domain.id]);
    }

    const makeForm = async (id: string, name: string, questions: unknown[], blocks: unknown[] | null) => {
      await q(`INSERT INTO "Page" (id, "workspaceType", title, kind, "createdById", "updatedAt") VALUES ($1, 'Lab', $2, 'Form', $3, now())`, [id, name, admin.id]);
      await q(
        `INSERT INTO "Form" (id, name, "createdById", "updatedAt", published, "rankedChoiceBlocks") VALUES ($1, $2, $3, now(), true, $4)`,
        [id, name, admin.id, blocks ? JSON.stringify({ version: 1, blocks }) : null],
      );
      return one(
        `INSERT INTO "FormVersion" (id, "formId", "versionNumber", questions, "createdById") VALUES (gen_random_uuid()::text, $1, 1, $2, $3) RETURNING id`,
        [id, JSON.stringify(questions), admin.id],
      );
    };
    const why = (key: string, label: string) => ({ key, type: 'textarea', required: true, data: { label } });
    const pick = (n: number) => ({
      key: `p${n}`,
      type: 'reference',
      required: true,
      data: { label: `Project Pref #${n}`, referenceSource: 'projects:active-in-term', referenceTermId: term.id },
    });
    const bidQuestions = [
      { key: 'learn', type: 'text', required: true, data: { label: 'What do you want to learn this term?' } },
      ...[1, 2, 3].flatMap((n) => [
        { key: `pb${n}`, type: 'pageBreak', required: false, data: { label: 'Project Selection' } },
        pick(n),
        { key: `pb${n}b`, type: 'pageBreak', required: false, data: { label: 'Individual Questions' } },
        why(`p${n}a`, 'What excites you most about this project?'),
        why(`p${n}b`, 'How do you think your skills fit this project well?'),
      ]),
      { key: 'prefs', type: 'pageBreak', required: false, data: { label: 'Preferences' } },
      { key: 'with', type: 'text', required: false, data: { label: 'Is there anyone you would like to be in a project with?' } },
    ];
    // No ranked choices yet: the first test sets them up from Settings.
    const bidVersion = await makeForm(BIDS_FORM, 'Project Bids Form 26F (e2e)', bidQuestions, null);
    await q(
      `INSERT INTO "StaffingCycleFormBinding" (id, "staffingCycleId", slot, "formId", "formVersionId", "updatedAt", "updatedById", "columnMapping")
       VALUES (gen_random_uuid()::text, $1, 'project-bids', $2, $3, now(), $4, $5)
       ON CONFLICT ("staffingCycleId", slot) DO UPDATE SET "formId" = $2, "formVersionId" = $3, "columnMapping" = $5`,
      [
        cycle.id,
        BIDS_FORM,
        bidVersion.id,
        admin.id,
        JSON.stringify({
          version: 1,
          entries: [
            ...[1, 2, 3].map((n, i) => ({ role: 'project', label: `Project ${n}`, source: 'question', questionKey: `p${n}`, order: i })),
            { role: 'hiredRoles', label: 'Hired roles', source: 'builtin', builtin: 'hiredRoles', order: 3 },
            { role: 'submitter', label: 'Submitted by', source: 'builtin', builtin: 'submitter', order: 4, hidden: true },
          ],
        }),
      ],
    );
    const [itc, evergreen, simplewaiver] = PROJECTS;
    const bids = await one(
      `INSERT INTO "FormSubmission" (id, "updatedAt", "formId", "formVersionId", "userId", "staffingCycleId", slot, answers)
       VALUES (gen_random_uuid()::text, now(), $1, $2, $3, $4, 'project-bids', $5) RETURNING id`,
      [
        BIDS_FORM,
        bidVersion.id,
        MEMBER,
        cycle.id,
        JSON.stringify({
          learn: 'Product thinking',
          p1: itc.id, p1a: 'ITC excites me', p1b: 'ITC skills fit',
          p2: evergreen.id, p2a: 'Evergreen excites me', p2b: 'Evergreen skills fit',
          p3: simplewaiver.id, p3a: 'SimpleWaiver excites me', p3b: 'SimpleWaiver skills fit',
          with: 'n/a',
        }),
      ],
    );
    for (const [i, p] of [itc, evergreen, simplewaiver].entries()) {
      await q(
        `INSERT INTO "StaffingPreference" (id, "userId", "staffingCycleId", "projectId", "domainId", level, "preferenceRank")
         VALUES (gen_random_uuid()::text, $1, $2, $3, $4, 'P2', $5)`,
        [MEMBER, cycle.id, p.id, domain.id, i + 1],
      );
    }

    const choice = (n: number, label: string) => ({
      key: `c${n}`,
      type: 'radio',
      required: true,
      data: { label, options: ['Smart Microscope', 'Pathology QC Device', 'BRIC Installations'] },
    });
    const engsQuestions = [
      choice(1, 'First Choice Project'), why('c1a', 'What excites you most about this project?'),
      choice(2, 'Second Choice Project'), why('c2a', 'What excites you most about this project?'),
      choice(3, 'Third Choice Project'), why('c3a', 'What excites you most about this project?'),
    ];
    const engsBlocks = [1, 2, 3].map((n) => ({ choiceKey: `c${n}`, followUpKeys: [`c${n}a`] }));
    const engsVersion = await makeForm(ENGS_FORM, 'ENGS Project Bids (e2e)', engsQuestions, engsBlocks);
    const engs = await one(
      `INSERT INTO "FormSubmission" (id, "updatedAt", "formId", "formVersionId", "userId", answers)
       VALUES (gen_random_uuid()::text, now(), $1, $2, $3, $4) RETURNING id`,
      [
        ENGS_FORM,
        engsVersion.id,
        MEMBER,
        JSON.stringify({
          c1: 'BRIC Installations', c1a: 'BRIC why',
          c2: 'Smart Microscope', c2a: 'Microscope why',
          c3: 'Pathology QC Device', c3a: 'QC why',
        }),
      ],
    );
    return { termId: term.id, bidsSubmissionId: bids.id, engsSubmissionId: engs.id };
  } finally {
    await db.end();
  }
}

async function storedAnswers(submissionId: string): Promise<Record<string, string>> {
  const db = new pg.Client(DATABASE_URL);
  await db.connect();
  try {
    return (await db.query(`SELECT answers FROM "FormSubmission" WHERE id = $1`, [submissionId])).rows[0].answers;
  } finally {
    await db.end();
  }
}

const editor = (page: Page) => page.locator('[data-side-panel="response"]');
const rankLabels = (dialog: Locator) => dialog.locator('[data-rank-card] button[aria-expanded] span').allTextContents();
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

async function dragHandle(page: Page, from: Locator, to: Locator, midway?: () => Promise<void>) {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + 8, { steps: 4 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + 12, { steps: 12 });
  await midway?.();
  await page.mouse.up();
}

test.describe.configure({ mode: 'serial' });

let fixture: Fixture;
test.beforeAll(async () => {
  fixture = await seed();
});

test('Core sets up the ranked choices once, from the form\'s settings', async ({ page, loginAs }) => {
  await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
  await page.goto(`/forms/edit/${BIDS_FORM}`);
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByText('Form settings', { exact: true }).click();
  const settings = page.getByRole('dialog').filter({ hasText: 'Ranked choices' });
  await settings.getByRole('button', { name: 'Fill in from this form' }).click();
  await expect(settings.getByText('Choice 3', { exact: true })).toBeVisible();
  await settings.getByText('Ranked choices', { exact: true }).scrollIntoViewIfNeeded();
  await shot(page, '1-settings-ranked-choices');
  await settings.getByRole('button', { name: 'Save ranked choices' }).click();
  await expect(settings.getByRole('button', { name: 'Save ranked choices' })).toBeHidden();

  const db = new pg.Client(DATABASE_URL);
  await db.connect();
  try {
    const { rows } = await db.query(`SELECT "rankedChoiceBlocks" FROM "Form" WHERE id = $1`, [BIDS_FORM]);
    expect(rows[0].rankedChoiceBlocks).toEqual({
      version: 1,
      blocks: [1, 2, 3].map((n) => ({ choiceKey: `p${n}`, followUpKeys: [`p${n}a`, `p${n}b`] })),
    });
  } finally {
    await db.end();
  }
});

test('Core reorders a member\'s project bids from the staffing board, with mouse and keyboard', async ({ page, loginAs }) => {
  await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
  await page.goto(`/core/term-forms/project-bids?term=${fixture.termId}`);
  await page.getByRole('button', { name: 'Bruno Fixture', exact: true }).click();
  await shot(page, '2-board-drawer');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();

  const dialog = editor(page);
  await expect(dialog.locator('[data-rank-card]')).toHaveCount(3);
  await expect.poll(() => rankLabels(dialog)).toEqual(['ITC Faculty-student engagement tool', 'Evergreen', 'SimpleWaiver']);
  await shot(page, '3-editor-open');

  // Mouse: drag ITC from first to last.
  await dragHandle(
    page,
    dialog.getByRole('button', { name: 'Drag ITC Faculty-student engagement tool to reorder' }),
    dialog.locator('[data-rank-card="3"]'),
    () => shot(page, '4-dragging'),
  );
  await expect.poll(() => rankLabels(dialog)).toEqual(['Evergreen', 'SimpleWaiver', 'ITC Faculty-student engagement tool']);

  // Keyboard: pick up SimpleWaiver, move it down one, drop; then put it back.
  const sw = dialog.getByRole('button', { name: 'Drag SimpleWaiver to reorder' });
  await sw.focus();
  // dnd-kit measures the list after pickup; real key presses are never instant.
  for (const key of ['Space', 'ArrowDown', 'Space']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(200);
  }
  await expect.poll(() => rankLabels(dialog)).toEqual(['Evergreen', 'ITC Faculty-student engagement tool', 'SimpleWaiver']);
  await dialog.getByRole('button', { name: 'Move SimpleWaiver up' }).click();
  await expect.poll(() => rankLabels(dialog)).toEqual(['Evergreen', 'SimpleWaiver', 'ITC Faculty-student engagement tool']);

  await dialog.locator('[data-rank-card="1"] button[aria-expanded]').click();
  await expect(dialog.locator('[data-rank-card="1"] textarea').first()).toHaveValue('Evergreen excites me');
  await shot(page, '5-reordered-expanded');

  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();

  expect(await storedAnswers(fixture.bidsSubmissionId)).toEqual({
    learn: 'Product thinking',
    p1: 'e2e-edit-evergreen', p1a: 'Evergreen excites me', p1b: 'Evergreen skills fit',
    p2: 'e2e-edit-simplewaiver', p2a: 'SimpleWaiver excites me', p2b: 'SimpleWaiver skills fit',
    p3: 'e2e-edit-itc', p3a: 'ITC excites me', p3b: 'ITC skills fit',
    with: 'n/a',
  });

  await page.reload();
  await expect(page.locator('tbody tr', { hasText: 'Bruno Fixture' })).toContainText('Evergreen');
  await page.getByRole('button', { name: 'Close panel' }).click();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeHidden();
  await shot(page, '6-board-after-save');
  await page.getByRole('button', { name: 'Bruno Fixture', exact: true }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect.poll(() => rankLabels(editor(page))).toEqual(['Evergreen', 'SimpleWaiver', 'ITC Faculty-student engagement tool']);
  await shot(page, '7-after-reload');
});

test('Core reorders choices on an engineering bids form from its results', async ({ page, loginAs }) => {
  await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
  await page.goto(`/forms/edit/${ENGS_FORM}?view=results&show=responses`);
  await page.locator('tbody tr', { hasText: 'Bruno Fixture' }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();

  const dialog = editor(page);
  await expect.poll(() => rankLabels(dialog)).toEqual(['BRIC Installations', 'Smart Microscope', 'Pathology QC Device']);
  await dialog.getByRole('button', { name: 'Move Smart Microscope up' }).click();
  await shot(page, '8-engineering-form');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();

  expect(await storedAnswers(fixture.engsSubmissionId)).toEqual({
    c1: 'Smart Microscope', c1a: 'Microscope why',
    c2: 'BRIC Installations', c2a: 'BRIC why',
    c3: 'Pathology QC Device', c3a: 'QC why',
  });
});

test('cancelling with unsaved changes asks first and keeps the saved response', async ({ page, loginAs }) => {
  await loginAs({ daliEmail: 'admin@dali.dartmouth.edu' });
  await page.goto(`/forms/edit/${ENGS_FORM}?view=results&show=responses`);
  await page.locator('tbody tr', { hasText: 'Bruno Fixture' }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const dialog = editor(page);
  await expect(dialog.locator('[data-rank-card]')).toHaveCount(3);
  const before = await storedAnswers(fixture.engsSubmissionId);
  await dialog.getByRole('button', { name: 'Move BRIC Installations up' }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
  expect(await storedAnswers(fixture.engsSubmissionId)).toEqual(before);
});
