export const BUBBLE_COLORS = { outline: "#14121c", fill: "#fffdf7", shadow: "#9ccfee" } as const;

type Rect = (x: number, y: number, w: number, h: number) => void;

// A pixel speech bubble: stepped corners, a shadow line along the bottom and a tail pointing down-left.
// p is one art pixel in screen pixels; tailX is where the tail leaves the bubble; the tail hangs 4p below.
export function drawPixelBubble(
  ctx: Pick<CanvasRenderingContext2D, "fillRect" | "fillStyle">,
  box: { x: number; y: number; w: number; h: number },
  p: number,
  tailX: number = box.x + box.w / 2,
) {
  const { x, y, w, h } = box;
  const paint = (color: string, rects: Parameters<Rect>[]) => {
    ctx.fillStyle = color;
    for (const r of rects) ctx.fillRect(...r);
  };
  const t = Math.round((tailX - x) / p) * p + x;
  paint(BUBBLE_COLORS.fill, [
    [x + 2 * p, y + p, w - 4 * p, h - 2 * p],
    [x + p, y + 2 * p, w - 2 * p, h - 4 * p],
  ]);
  paint(BUBBLE_COLORS.shadow, [[x + 2 * p, y + h - 2 * p, w - 4 * p, p]]);
  paint(BUBBLE_COLORS.outline, [
    [x + 2 * p, y, w - 4 * p, p],
    [x + 2 * p, y + h - p, w - 4 * p, p],
    [x, y + 2 * p, p, h - 4 * p],
    [x + w - p, y + 2 * p, p, h - 4 * p],
    [x + p, y + p, p, p],
    [x + w - 2 * p, y + p, p, p],
    [x + p, y + h - 2 * p, p, p],
    [x + w - 2 * p, y + h - 2 * p, p, p],
  ]);
  const b = y + h;
  paint(BUBBLE_COLORS.fill, [
    [t - p, b - p, 3 * p, p],
    [t - p, b, 2 * p, p],
    [t - p, b + p, p, p],
  ]);
  paint(BUBBLE_COLORS.shadow, [[t - 2 * p, b + 2 * p, p, p]]);
  paint(BUBBLE_COLORS.outline, [
    [t - 2 * p, b, p, 2 * p],
    [t + p, b, p, p],
    [t, b + p, p, p],
    [t - 3 * p, b + 2 * p, p, 2 * p],
    [t - p, b + 2 * p, p, p],
    [t - 2 * p, b + 3 * p, p, p],
  ]);
}
