// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const submit = vi.fn();
vi.mock("react-router", () => ({
  useFetcher: () => ({ submit, state: "idle", data: undefined, Form: "form" }),
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
  useRevalidator: () => ({ revalidate: vi.fn(), state: "idle" }),
}));
vi.mock("~/components/ui/floating", () => ({
  Menu: Object.assign(
    ({ trigger, children, ariaLabel }: { trigger: ReactNode; children: ReactNode; ariaLabel: string }) =>
      createElement("div", { "data-menu": ariaLabel }, trigger, children),
    {
      Item: ({ children, onSelect, disabled }: { children: ReactNode; onSelect?: () => void; disabled?: boolean }) =>
        createElement("button", { onClick: onSelect, disabled, "data-item": "" }, children),
      Sub: ({ label, children }: { label: string; children: ReactNode }) =>
        createElement("div", { "data-sub": label }, children),
      Separator: () => null,
    },
  ),
}));
vi.mock("~/components/ui/IconButton", () => ({
  IconButton: ({ label }: { label: string }) => createElement("button", { "aria-label": label }),
}));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ prompt: vi.fn() }), useConfirmSubmit: () => () => undefined }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn() }) }));
vi.mock("~/forms/components/ResponseDrawer", () => ({ ResponseDrawer: () => null }));
vi.mock("~/forms/components/ResultsControls", () => ({ CsvLink: () => null }));
vi.mock("~/components/Modal", () => ({ Modal: () => null, ModalHeader: () => null }));
vi.mock("~/projects/components/SlotColumnMapper", () => ({ StatusAnswerMap: () => null }));

import { BoardTable, type BoardRow } from "~/projects/components/BoardTable";

let container: HTMLDivElement;
let root: Root | undefined;
afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = undefined;
  submit.mockClear();
});

const ROW: BoardRow = {
  submissionId: "s1",
  enteredBy: null,
  userId: "u1",
  name: "Ada Lovelace",
  email: null,
  cells: { "q:pref1": "Alpha" },
  detailFields: [],
};

async function render(props: { rows: BoardRow[]; editable: boolean; emptyMessage?: string }) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root!.render(
      createElement(BoardTable<BoardRow>, {
        columns: [{ key: "q:pref1", label: "Project 1", role: "project" }],
        addable: [
          { key: "q:pref2", label: "Project Pref #2" },
          { key: "builtin:hiredRoles", label: "Hired roles" },
        ],
        roleChoices: [
          { value: "display", label: "Nothing, just show it" },
          { value: "project", label: "Project" },
        ],
        rows: props.rows,
        editable: props.editable,
        emptyMessage: props.emptyMessage ?? "No project bids submissions yet.",
      }),
    ),
  );
}

const addItem = (label: string) =>
  [...container.querySelectorAll("[data-menu='Add a column'] [data-item]")].find(
    (b) => b.textContent === label,
  ) as HTMLButtonElement | undefined;
const body = () => [...container.querySelectorAll("tbody td")].map((td) => td.textContent);
const sentOp = () => JSON.parse(submit.mock.calls[0][0].op);

describe("BoardTable", () => {
  it("lets a manager set up columns on a connected form with no responses", async () => {
    await render({ rows: [], editable: true });
    expect(body()).toEqual(["No project bids submissions yet."]);
    expect(container.querySelector("[data-menu='Project 1 column']")).not.toBeNull();

    await act(() => addItem("Hired roles")!.click());
    expect(submit.mock.calls[0][0].intent).toBe("set-slot-column");
    expect(sentOp()).toEqual({ op: "show", id: "builtin:hiredRoles" });
  });

  it("keeps the setup controls when filters match no one", async () => {
    await render({ rows: [], editable: true, emptyMessage: "No members match the current filters." });
    expect(body()).toEqual(["No members match the current filters."]);
    expect(addItem("Project Pref #2")).toBeDefined();
  });

  it("gives a read-only viewer the header but no controls", async () => {
    await render({ rows: [], editable: false });
    expect(container.querySelector("[aria-label='Add a column']")).toBeNull();
    expect(container.querySelector("[data-menu='Project 1 column']")).toBeNull();
    expect([...container.querySelectorAll("th")].map((th) => th.textContent)).toEqual(["Member", "Project 1"]);
  });

  it("shows responses without the empty message once there are rows", async () => {
    await render({ rows: [ROW], editable: true });
    expect(body()).toEqual(["Ada Lovelace", "Alpha", ""]);
    expect(container.textContent).not.toContain("No project bids submissions yet.");
  });
});
