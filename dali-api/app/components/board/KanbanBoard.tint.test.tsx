import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { APP_CSS, contrast, over, token, type Mode } from "~/__tests__/guards/lib/contrast";
import { KanbanBoard, type KanbanColumn } from "~/components/board/KanbanBoard";
import { STATUS_DOT, type StatusMeaning } from "~/lib/status-meaning";

const board = (column: Partial<KanbanColumn<string>>) =>
  renderToStaticMarkup(
    <KanbanBoard<string>
      id="b"
      columns={[{ id: "c", title: "Accepted", cards: ["x"], ...column }]}
      getCardId={(c) => c}
      getCardData={() => ({})}
      renderCard={(c) => c}
      draggable={false}
      onDragEnd={() => {}}
      emptyLabel="Nothing here"
    />,
  );

describe("a column's tint", () => {
  it("takes the color of the column's dot, and keeps the dot, the name and the count", () => {
    const html = board({ meaning: "done", tint: "status" });
    expect(html).toContain('data-tint="done"');
    expect(html).toContain('data-meaning="done"');
    expect(html).toContain("Accepted");
    expect(html).toMatch(/data-slot="count"[^>]*>1</);
  });

  it("does nothing when it isn't asked for, or has no status to take a color from", () => {
    expect(board({ meaning: "done" })).not.toContain("data-tint");
    expect(board({ tint: "status" })).not.toContain("data-tint");
  });

  it("can be quiet, for a column that isn't a step", () => {
    const html = board({ tint: "quiet" });
    expect(html).toContain('data-tint="quiet"');
    expect(html).toContain("bg-os-well");
    expect(html).not.toMatch(/data-testid="board-column"[^>]*bg-card/);
  });

  it("has a color for every meaning, and its words stay readable on it", () => {
    const share = Number(APP_CSS.match(/var\(--column-tint\) (\d+)%/)![1]) / 100;
    const muted = Number(APP_CSS.match(/--color-os-muted: color-mix\(in srgb, var\(--color-os-fg\) (\d+)%/)![1]) / 100;
    for (const meaning of Object.keys(STATUS_DOT) as StatusMeaning[]) {
      expect(APP_CSS).toContain(`--column-tint: var(--color-os-dot-${meaning})`);
      for (const mode of ["light", "dark"] as Mode[]) {
        const ground = over(token(`os-dot-${meaning}`, mode), share, token("os-card", mode));
        expect(contrast(token("os-fg", mode), ground), `${meaning} ${mode}`).toBeGreaterThanOrEqual(7);
        expect(contrast(over(token("os-fg", mode), muted, ground), ground), `${meaning} ${mode} count`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
