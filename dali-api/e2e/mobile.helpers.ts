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
