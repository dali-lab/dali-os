import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { test, expect } from './fixtures';
import { expectTextStaysPut } from './mobile.helpers';

const ADMIN = 'admin@dali.dartmouth.edu';
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://dali:dali@localhost:5432/dali';
const LONG_ACTION = 'education.session.checkin.close';
const id = `e2e-long-${randomBytes(4).toString('hex')}`;

async function sql(query: string, params: unknown[] = []) {
  const client = new pg.Client(DATABASE_URL);
  await client.connect();
  try {
    await client.query(query, params);
  } finally {
    await client.end();
  }
}

test.describe('long names with no spaces stay inside their row', () => {
  test.beforeEach(({ loginAs }) => loginAs({ daliEmail: ADMIN }));

  test.describe('audit actions', () => {
    test.beforeEach(() =>
      sql(`INSERT INTO "AuditLog" (id, action, "userId", "targetId", ip) SELECT $1, $2, id, $1, '192.0.2.1' FROM "User" WHERE "daliEmail" = $3`, [
        id,
        LONG_ACTION,
        ADMIN,
      ]),
    );
    test.afterEach(() => sql('DELETE FROM "AuditLog" WHERE id = $1', [id]));

    test('audit log on a phone', async ({ page }) => {
      await page.goto(`/admin/insights/audit-log?targetId=${id}`);
      await expect(page.getByText(LONG_ACTION)).toBeVisible();
      await expectTextStaysPut(page.locator('main ol li').first(), 'audit log row');
    });

    test('recent activity and health tiles on a small laptop', async ({ page }) => {
      await page.setViewportSize({ width: 1024, height: 800 });
      await page.goto('/admin');
      const recent = page.getByRole('region', { name: 'Recent activity' });
      await expect(recent.getByText(LONG_ACTION).first()).toBeVisible();
      await expectTextStaysPut(recent, 'recent activity');
      for (const tile of await page.getByRole('region', { name: 'System health' }).getByRole('link').all()) {
        await expectTextStaysPut(tile, 'health tile');
      }
    });
  });

  test('webhook event names', async ({ page }) => {
    await page.goto('/settings/developer');
    await page.getByRole('button', { name: 'New webhook' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /^Education/ }).click();
    await expect(dialog.getByText('education.certificate_template.updated')).toBeVisible();
    await expectTextStaysPut(dialog.getByRole('group', { name: 'Events' }), 'webhook events');
  });

  test('expense category chart strings', async ({ page }) => {
    await sql('INSERT INTO "ExpenseCategory" (id, label, "sortOrder", "chartString") VALUES ($1, $1, 999, $2)', [
      id,
      '20.722.161028.128512.4000.6251',
    ]);
    try {
      await page.goto('/core/expenses?tab=cards');
      const row = page.getByRole('region', { name: 'Categories' }).getByRole('listitem').filter({ hasText: id });
      await expectTextStaysPut(row, 'expense category');
      expect((await row.getByText(id).boundingBox())!.width).toBeGreaterThan(60);
    } finally {
      await sql('DELETE FROM "ExpenseCategory" WHERE id = $1', [id]);
    }
  });

  test('partner invite emails', async ({ page }) => {
    const email = `${id}.partner.contact@dartmouthhitchcockmedicalcenter.example`;
    await sql(
      `INSERT INTO "PartnerInvite" (id, "partnerOrgId", email, "tokenHash", "expiresAt") VALUES ($1, 'partner-tuck-school', $2, $1, now() + interval '7 days')`,
      [id, email],
    );
    try {
      await page.goto('/core/partners/orgs/partner-tuck-school?tab=contacts');
      await expectTextStaysPut(page.getByRole('listitem').filter({ hasText: email }), 'partner invite');
    } finally {
      await sql('DELETE FROM "PartnerInvite" WHERE id = $1', [id]);
    }
  });

  test('a challenge form next to its Add button', async ({ page }) => {
    await page.goto('/hiring/lead/cycle/cycle-winter-2028');
    const add = page.getByRole('button', { name: 'Add challenge' }).first();
    await expectTextStaysPut(add.locator('xpath=../..'), 'challenge line');
  });
});
