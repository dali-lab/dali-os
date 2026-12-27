// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const m = vi.hoisted(() => ({
  selects: {} as Record<string, { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }>,
}));
vi.mock("~/components/ui/floating", () => ({
  Select: (props: { ariaLabel: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) => {
    m.selects[props.ariaLabel] = props;
    return createElement("div", { "data-select": props.ariaLabel }, props.value);
  },
}));

import { StatementUpload, type LastBatch } from "../StatementUpload";
import type { ImportSummaryView } from "../types";

let container: HTMLDivElement;
let root: Root;

const FILE = "Date,Description,Amount,Status\n11/17/2026,A,1.00,Posted\n11/18/2026,B,2.00,Pending\n11/19/2026,C,3.00,Pending";
const summary: ImportSummaryView = { imported: 2, skipped: 5, skippedPending: 1, batchId: "b1", matched: 1, needsReceipt: 1, notOnStatement: 0, ambiguous: 0, errors: [] };

function mount(over: { summary?: ImportSummaryView | null; lastBatch?: LastBatch | null; onImport?: () => void; onUndo?: () => void } = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      createElement(StatementUpload, {
        cardId: "k1",
        busy: false,
        error: null,
        summary: over.summary ?? null,
        lastBatch: over.lastBatch ?? null,
        onImport: over.onImport ?? vi.fn(),
        onUndo: over.onUndo ?? vi.fn(),
      }),
    ),
  );
}

async function pick(text: string) {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File([text], "statement.csv", { type: "text/csv" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  m.selects = {};
});

const text = () => container.textContent ?? "";

describe("StatementUpload", () => {
  it("offers an optional status column next to the other three", async () => {
    mount();
    await pick(FILE);
    expect(Object.keys(m.selects)).toEqual(["Date column", "Merchant column", "Amount column", "Status column"]);
    expect(m.selects["Status column"].options.map((o) => o.label)).toEqual(["None", "Date", "Description", "Amount", "Status"]);
    expect(text()).toContain("Status column, if there is one");
  });

  it("says how many rows are left out once a status column is chosen", async () => {
    mount();
    await pick(FILE);
    expect(text()).not.toContain("left out");
    await act(async () => m.selects["Status column"].onChange("Status"));
    expect(text()).toContain("2 rows say Pending and are left out. They come in with a later upload once they post.");
  });

  it("imports with the status column in the fields", async () => {
    const onImport = vi.fn();
    mount({ onImport });
    await pick(FILE);
    for (const [label, column] of [["Date column", "Date"], ["Merchant column", "Description"], ["Amount column", "Amount"], ["Status column", "Status"]]) {
      await act(async () => m.selects[label].onChange(column));
    }
    await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === "Import")!.click());
    expect(onImport).toHaveBeenCalledWith(expect.objectContaining({ cardId: "k1", status: "Status" }));
  });

  it("dates the last upload by the day it was in Hanover", () => {
    vi.useFakeTimers({ now: new Date("2026-12-27T12:00:00Z"), toFake: ["Date"] });
    mount({ lastBatch: { id: "b1", count: 2, importedAt: "2026-12-26T01:00:00.000Z" } });
    vi.useRealTimers();
    expect(text()).toContain("Last upload on Dec 25 added 2 charges.");
  });

  it("shows the file name, the summary and Undo upload after an import", async () => {
    const onUndo = vi.fn();
    const lastBatch = { id: "b1", count: 2, importedAt: "2026-12-01T00:00:00.000Z" };
    mount({ summary, lastBatch, onUndo });
    await pick(FILE);
    expect(text()).toContain("statement.csv.");
    expect(text()).toContain("2 new charges. 5 were already here from the last upload. 1 pending charge left out until it posts.");
    await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === "Undo upload")!.click());
    expect(onUndo).toHaveBeenCalledWith(lastBatch);
  });
});
