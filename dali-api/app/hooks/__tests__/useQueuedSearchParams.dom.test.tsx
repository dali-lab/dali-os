// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { useQueuedSearchParams } from "../useQueuedSearchParams";

let root: Root;
let set: ReturnType<typeof useQueuedSearchParams>[1];
function Probe() {
  set = useQueuedSearchParams()[1];
  return null;
}
const without = (key: string) => (prev: URLSearchParams) => {
  prev.delete(key);
  return prev;
};

async function open(url: string) {
  const router = createMemoryRouter([{ path: "/", element: <Probe /> }], { initialEntries: [url] });
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(<RouterProvider router={router} />));
  return router;
}
afterEach(() => act(() => root.unmount()));

describe("useQueuedSearchParams", () => {
  it("keeps both of two writes made in one tick", async () => {
    const router = await open("/?q=ada&status=open&term=t1");
    await act(async () => {
      set(without("q"));
      set(without("status"));
    });
    expect(router.state.location.search).toBe("?term=t1");
  });

  it("starts from the URL again after it changes elsewhere", async () => {
    const router = await open("/?q=ada");
    await act(async () => set(without("q")));
    await act(async () => void (await router.navigate("/?q=lovelace&status=open")));
    await act(async () => set(without("status")));
    expect(router.state.location.search).toBe("?q=lovelace");
  });

  it("a setter held from an earlier render still builds on the current URL", async () => {
    const router = await open("/?q=ada");
    const held = set;
    await act(async () => void (await router.navigate("/?q=ada&status=open")));
    await act(async () => held(without("q")));
    expect(router.state.location.search).toBe("?status=open");
  });
});
