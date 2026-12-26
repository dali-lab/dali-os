// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const submit = vi.fn();
const setParams = vi.fn();
let urlParams = new URLSearchParams();
const panelProps = vi.fn();
vi.mock("react-router", () => ({
  useFetcher: () => ({ submit, state: "idle", data: undefined, Form: "form" }),
  useSearchParams: () => [urlParams, setParams],
  useLocation: () => ({ pathname: "/", search: "" }),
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
vi.mock("~/forms/components/ResponsePanel", () => ({
  RESPONSE_PANEL: "response",
  ResponsePanel: (props: unknown) => {
    panelProps(props);
    return null;
  },
}));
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
  setParams.mockClear();
  panelProps.mockClear();
  urlParams = new URLSearchParams();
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

async function render(props: { rows: BoardRow[]; editable: boolean; canDelete?: boolean; emptyMessage?: string }) {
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
        canDelete: props.canDelete,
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

  it("opens a row into the response panel from the side param, with the board label", async () => {
    urlParams = new URLSearchParams("side=response:u1");
    await render({ rows: [ROW], editable: true });
    const props = panelProps.mock.calls.at(-1)![0];
    expect(props.id).toBe("u1");
    expect(props.listLabel).toBe("Responses");
    expect(props.rows).toEqual([expect.objectContaining({ id: "u1", submissionId: "s1", name: "Ada Lovelace", canEdit: false })]);
  });

  it("opens no panel until a row is chosen", async () => {
    await render({ rows: [ROW], editable: true });
    expect(panelProps).not.toHaveBeenCalled();
  });

  it("rewrites the old open param into the side param", async () => {
    urlParams = new URLSearchParams("open=u1&q=ada");
    await render({ rows: [ROW], editable: true });
    const update = setParams.mock.calls[0][0] as (prev: URLSearchParams) => URLSearchParams;
    const next = update(new URLSearchParams("open=u1&q=ada"));
    expect(next.get("side")).toBe("response:u1");
    expect(next.has("open")).toBe(false);
    expect(next.get("q")).toBe("ada");
  });

  it("lets managers who can delete edit a response", async () => {
    urlParams = new URLSearchParams("side=response:u1");
    await render({ rows: [ROW], editable: true, canDelete: true });
    expect(panelProps.mock.calls.at(-1)![0].rows[0].canEdit).toBe(true);
  });
});
