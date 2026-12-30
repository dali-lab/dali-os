import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { hydrated } from './mobile.helpers';

/** Scrolls the open list to its end, then looks for rows showing anywhere from the panel's top edge to the search box's bottom edge. */
async function expectRowsStayUnderSearch(page: Page, searchName: string) {
  const search = page.getByRole('combobox', { name: searchName });
  await expect(search).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const before = await search.boundingBox();
  const seen = await search.evaluate(async (input) => {
    const list = document.getElementById(input.getAttribute('aria-controls')!)!;
    let scroller: HTMLElement = list;
    while (scroller.scrollHeight <= scroller.clientHeight || getComputedStyle(scroller).overflowY === 'visible') {
      if (!scroller.parentElement) return { scrolled: 0, rows: [] };
      scroller = scroller.parentElement;
    }
    const panel = list.closest('[data-floating-ui-focusable]')!.getBoundingClientRect();
    const rows = new Set<string>();
    for (const top of [scroller.scrollHeight / 2, scroller.scrollHeight]) {
      scroller.scrollTop = top;
      await new Promise((r) => requestAnimationFrame(r));
      for (let y = panel.top; y < input.getBoundingClientRect().bottom; y++) {
        const row = document.elementFromPoint(panel.left + panel.width / 2, y)?.closest('[role="option"]');
        if (row) rows.add(`${row.textContent} at ${Math.round(y - panel.top)}px`);
      }
    }
    return { scrolled: scroller.scrollTop, rows: [...rows] };
  });
  expect(seen.scrolled, 'the list is long enough to scroll').toBeGreaterThan(0);
  expect(seen.rows, 'rows showing above or behind the search box').toEqual([]);
  expect((await search.boundingBox())!.y, 'the search box moved').toBeCloseTo(before!.y, 0);
}

/** Arrows up from the last row to the first; the highlighted row must be in the open at every step. */
async function expectArrowsKeepRowInView(page: Page, searchName: string) {
  const search = page.getByRole('combobox', { name: searchName });
  await search.focus();
  const hidden: string[] = [];
  const rows = await page.getByRole('option').count();
  for (let i = 0; i < Math.min(rows, 20); i++) {
    await search.press('ArrowUp');
    const covered = await search.evaluate((input) => {
      const row = document.getElementById(input.getAttribute('aria-activedescendant') ?? '');
      if (!row) return 'no highlighted row';
      const box = row.getBoundingClientRect();
      const inView = [box.top + 2, box.bottom - 2].every((y) => row.contains(document.elementFromPoint(box.left + box.width / 2, y)));
      return inView ? null : row.textContent;
    });
    if (covered) hidden.push(covered);
  }
  expect(hidden, 'highlighted rows hidden behind something').toEqual([]);
}

async function press(button: Locator) {
  await hydrated(button);
  await button.click();
}

test.describe('a search box in a dropdown stays above the rows it narrows', () => {
  test.use({ viewport: { width: 1280, height: 420 } });
  test.beforeEach(({ loginAs }) => loginAs({ daliEmail: 'admin@dali.dartmouth.edu' }));

  test('in the Filter menu', async ({ page }) => {
    await page.goto('/admin/insights/audit-log');
    await press(page.getByRole('button', { name: 'Filter', exact: true }));
    await press(page.getByRole('button', { name: 'Action', exact: true }));
    await expectRowsStayUnderSearch(page, 'Search action');
    await expect(page.getByRole('button', { name: 'Filters /' })).toBeInViewport();
    await expectArrowsKeepRowInView(page, 'Search action');
  });

  test('in a filter chip', async ({ page }) => {
    await page.goto('/admin/insights/audit-log?action=session.revoke');
    await press(page.getByRole('button', { name: 'Action: session.revoke. Edit' }));
    await expectRowsStayUnderSearch(page, 'Search action');
    await expectArrowsKeepRowInView(page, 'Search action');
  });

  test('in a field that takes several', async ({ page }) => {
    await page.goto('/members/groups');
    await press(page.getByRole('button', { name: 'New group' }).first());
    await press(page.getByRole('button', { name: 'Members', exact: true }));
    await expectRowsStayUnderSearch(page, 'Search by name or email');
    await expectArrowsKeepRowInView(page, 'Search by name or email');
  });

  test('in a field that takes one', async ({ page }) => {
    await page.goto('/projects/project-dali-os?tab=progress');
    await press(page.getByRole('button', { name: /^New task/ }).first());
    await press(page.getByRole('button', { name: 'Part of' }));
    await expectRowsStayUnderSearch(page, 'Search epics and stories');
    await expectArrowsKeepRowInView(page, 'Search epics and stories');
  });
});
