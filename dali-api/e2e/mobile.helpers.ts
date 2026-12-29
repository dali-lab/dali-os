import { expect, type Locator, type Page } from '@playwright/test';

export async function expectInViewport(page: Page, locator: Locator, label?: string) {
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('mobile helpers need a fixed viewport');
  const box = await locator.boundingBox();
  expect(box, `${label ?? 'element'} has no box (not rendered)`).not.toBeNull();
  const b = box!;
  expect(b.x, `${label ?? 'element'} starts left of the viewport`).toBeGreaterThanOrEqual(-1);
  expect(b.x + b.width, `${label ?? 'element'} ends past the right edge`).toBeLessThanOrEqual(viewport.width + 1);
}

export async function expectTouchTarget(locator: Locator, min = 40, label?: string) {
  const box = await locator.boundingBox();
  expect(box, `${label ?? 'target'} has no box`).not.toBeNull();
  expect(box!.height, `${label ?? 'target'} height`).toBeGreaterThanOrEqual(min - 0.5);
  expect(box!.width, `${label ?? 'target'} width`).toBeGreaterThanOrEqual(min - 0.5);
}

export async function expectVisibleOnTouch(locator: Locator, label?: string) {
  await expect(locator, `${label ?? 'control'} should be visible on touch`).toBeVisible();
  const opacity = await locator.evaluate((el) => {
    let node: Element | null = el;
    let o = 1;
    while (node) {
      o *= Number(getComputedStyle(node).opacity || '1');
      node = node.parentElement;
    }
    return o;
  });
  expect(opacity, `${label ?? 'control'} is transparent on touch`).toBeGreaterThan(0.5);
}

export async function computedFontSizePx(locator: Locator): Promise<number> {
  return locator.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
}

/** Fails when text in `root` runs over other text, a button, or the edge of `root`. */
export async function expectTextStaysPut(root: Locator, label: string) {
  await expect(root).toBeVisible();
  const problems = await root.evaluate((el) => {
    const edge = el.getBoundingClientRect().right;
    type Piece = { owner: Element; name: string; left: number; right: number; top: number; bottom: number };
    const pieces: Piece[] = [];
    const add = (owner: Element, name: string, r: DOMRect) => {
      let { left, right, top, bottom } = r;
      for (let node: Element | null = owner; node && el.contains(node); node = node.parentElement) {
        if (getComputedStyle(node).overflowX === 'visible') continue;
        const clip = node.getBoundingClientRect();
        left = Math.max(left, clip.left);
        right = Math.min(right, clip.right);
        top = Math.max(top, clip.top);
        bottom = Math.min(bottom, clip.bottom);
      }
      if (right - left > 2 && bottom - top > 5) pieces.push({ owner, name, left, right, top, bottom });
    };
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode;
      const owner = text.parentElement!;
      if (!text.textContent?.trim() || owner.closest('.sr-only')) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const r of range.getClientRects()) add(owner, text.textContent.trim(), r);
    }
    for (const button of el.querySelectorAll('button[aria-label]')) {
      if (!button.textContent?.trim()) add(button, `button ${button.getAttribute('aria-label')}`, button.getBoundingClientRect());
    }
    const found = pieces.filter((p) => p.right > edge + 1).map((p) => `"${p.name}" runs past the edge`);
    pieces.forEach((a, i) => {
      for (const b of pieces.slice(i + 1)) {
        if (a.owner === b.owner) continue;
        const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (x > 2 && y > 5) found.push(`"${a.name}" covers "${b.name}"`);
      }
    });
    return found;
  });
  expect(problems, label).toEqual([]);
}

/** Waits until React has attached its handlers, so the first press counts. */
export async function hydrated(locator: Locator) {
  await expect(locator).toBeVisible({ timeout: 90_000 });
  await expect
    .poll(() => locator.evaluate((el) => Object.keys(el).some((k) => k.startsWith('__reactProps'))), { timeout: 90_000 })
    .toBe(true);
}
