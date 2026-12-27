// @vitest-environment jsdom
import { act } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, it } from "vitest";
import { useRecordPanel } from "~/components/side-panel/use-side-panel";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { renderDom } from "~/test-utils/render";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Match = { shouldLoad: boolean; route: { id: string }; resolve: () => Promise<unknown> };
const dataStrategy = async ({ matches }: { matches: Match[] }) =>
  Object.fromEntries(await Promise.all(matches.filter((m) => m.shouldLoad).map(async (m) => [m.route.id, await m.resolve()])));

let board: { search: (q: string) => void; panel: ReturnType<typeof useRecordPanel> };
function Board() {
  const [, search] = useSearchParamState("q", { debounceMs: 300 });
  board = { search, panel: useRecordPanel("bid") };
  return null;
}

it.each([
  ["opens a card", "", () => board.panel.open("u2"), "u2"],
  ["closes the card", "?side=bid:u2", () => board.panel.close(), null],
])("%s right after a search, keeping the search", async (_name, search, press, id) => {
  const router = createMemoryRouter(
    [{ id: "s", path: "/core/staffing", loader: async () => (await wait(200), 1), Component: Board }],
    { initialEntries: [`/core/staffing${search}`], dataStrategy } as never,
  );
  renderDom(<RouterProvider router={router} />);
  await act(() => wait(260));
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  env.IS_REACT_ACT_ENVIRONMENT = false;
  board.search("gra");
  await wait(150);
  press();
  await wait(1000);
  env.IS_REACT_ACT_ENVIRONMENT = true;
  expect(new URLSearchParams(router.state.location.search).get("q")).toBe("gra");
  expect(board.panel.id).toBe(id);
});
