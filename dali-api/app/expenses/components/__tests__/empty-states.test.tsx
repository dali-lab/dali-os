import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NoCardsState, NoChargesState } from "../CardsTab";
import { ExpenseTable } from "../ExpenseList";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

describe("expenses empty states", () => {
  it("draws the receipt art for an empty expense list", () => {
    const html = renderToStaticMarkup(
      <ExpenseTable rows={[]} onOpen={vi.fn()} empty={<EmptyState art="receipt" title="No expenses yet" />} />,
    );
    expect(html).toContain('data-empty-state-art="receipt"');
    expect(html).toContain("No expenses yet");
  });

  it("offers New card only when an add handler is given", () => {
    const withAdd = renderToStaticMarkup(<NoCardsState onAdd={vi.fn()} />);
    expect(withAdd).toContain('data-empty-state-art="card-plus"');
    expect(withAdd).toContain("No cards yet");
    expect(withAdd).toContain("New card");
    expect(renderToStaticMarkup(<NoCardsState />)).not.toContain("New card");
  });

  it("draws the statement art for a card with no charges", () => {
    const html = renderToStaticMarkup(<NoChargesState />);
    expect(html).toContain('data-empty-state-art="statement-upload"');
    expect(html).toContain("No charges on this card yet");
  });
});
