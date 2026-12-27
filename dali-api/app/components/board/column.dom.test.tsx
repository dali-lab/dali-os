import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { KanbanBoard, type KanbanColumn } from "./KanbanBoard";

type Card = { id: string };
const board = (column: Partial<KanbanColumn<Card>>) =>
  renderToStaticMarkup(
    <KanbanBoard<Card>
      id="b"
      columns={[{ id: "c", title: "In review", cards: [{ id: "1" }, { id: "2" }], ...column }]}
      getCardId={(c) => c.id}
      getCardData={() => ({})}
      renderCard={(c) => <p>{c.id}</p>}
      draggable={false}
      emptyLabel="Nothing here"
      onDragEnd={() => {}}
    />,
  );

describe("board column header", () => {
  it("draws the dot, the name and the number of cards", () => {
    const html = board({ meaning: "waiting" });
    expect(html).toContain('data-meaning="waiting"');
    expect(html).toMatch(/In review<\/span><span data-slot="count"[^>]*>2</);
  });

  it("takes a count of its own", () => {
    expect(board({ count: 7 })).toMatch(/data-slot="count"[^>]*>7</);
  });

  it("has no dot when the columns are not statuses", () => {
    expect(board({})).not.toContain("data-meaning");
  });

  it("can be replaced, and is empty on a collapsed column", () => {
    expect(board({ header: <b>Custom</b> })).not.toContain("In review");
    expect(board({ collapsed: true })).not.toContain("In review");
  });
});
