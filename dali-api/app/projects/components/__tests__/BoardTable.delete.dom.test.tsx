// @vitest-environment jsdom
import { act, useRef, type ReactNode } from "react";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { expect, it, vi } from "vitest";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import { renderDom } from "~/test-utils/render";

vi.mock("~/components/ui/toast", () => ({ useToast: () => ({}) }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({}), useConfirmSubmit: () => () => () => undefined }));
vi.mock("~/forms/components/ResponsePanel", () => ({
  RESPONSE_PANEL: "response",
  // Like the real panel, it keeps showing a record that has left the list.
  ResponsePanel: ({ id, rows }: { id: string; rows: { id: string; actions?: ReactNode }[] }) => {
    const shown = useRef<ReactNode>(null);
    shown.current = rows.find((r) => r.id === id)?.actions ?? shown.current;
    return <div>{shown.current}</div>;
  },
}));
vi.mock("~/forms/components/ResponseTable", () => ({
  ResponseTable: ({ rows }: { rows: { name: string }[] }) => <p data-testid="table">{rows.map((r) => r.name).join(", ")}</p>,
}));

import { BoardTable } from "../BoardTable";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const row = (userId: string, submissionId: string, name: string) => ({
  userId,
  submissionId,
  name,
  email: null,
  enteredBy: null,
  cells: {},
  detailFields: [],
});

type Match = { shouldLoad: boolean; route: { id: string }; resolve: () => Promise<unknown> };
// Framework mode always has a data strategy; without one the router reloads in a different order.
const dataStrategy = async ({ matches }: { matches: Match[] }) =>
  Object.fromEntries(await Promise.all(matches.filter((m) => m.shouldLoad).map(async (m) => [m.route.id, await m.resolve()])));

function Page() {
  const { rows } = useLoaderData() as { rows: unknown[] };
  const props = { columns: [], addable: [], roleChoices: [], rows, editable: true, canDelete: true, emptyMessage: "none" };
  return <BoardTable {...(props as never as Parameters<typeof BoardTable>[0])} />;
}

it("takes a deleted response out of the table", async () => {
  let rows = [row("u1", "s1", "Ada"), row("u2", "s2", "Grace")];
  const router = createMemoryRouter(
    [
      {
        id: "slot",
        path: "/core/term-forms/:slot",
        loader: async () => {
          await wait(20);
          return { rows };
        },
        action: () => {
          rows = rows.filter((r) => r.submissionId !== "s1");
          return { ok: true };
        },
        shouldRevalidate: (args) => skipClientOnlySearchChange(args, ["term"]),
        element: <Page />,
      },
    ],
    { initialEntries: ["/core/term-forms/project-bids?term=t1&side=response:u1"], dataStrategy } as never,
  );
  const { container } = renderDom(<RouterProvider router={router} />);
  await act(() => wait(60));
  const table = () => container.querySelector("[data-testid=table]")!.textContent;
  expect(table()).toBe("Ada, Grace");

  // Outside act, which would hold effects back until the reload had landed.
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  env.IS_REACT_ACT_ENVIRONMENT = false;
  [...document.querySelectorAll("button")].find((b) => b.textContent === "Delete response")!.click();
  await wait(300);
  env.IS_REACT_ACT_ENVIRONMENT = true;

  expect(table()).toBe("Grace");
  expect(router.state.location.search).toBe("?term=t1");
});
