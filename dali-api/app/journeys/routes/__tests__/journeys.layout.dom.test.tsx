// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import JourneysLayout from "../journeys.layout";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function backdropAt(path: string) {
  const router = createMemoryRouter(
    [
      {
        element: <JourneysLayout />,
        children: [
          { path: "/journeys/:domain", handle: { plainGround: true }, element: <p>list</p> },
          { path: "/journeys/:domain/:journeyId", element: <p>journey</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(<RouterProvider router={router} />));
  const found = host.querySelector(".os-glass-backdrop") !== null;
  act(() => root.unmount());
  host.remove();
  return found;
}

describe("journeys layout background", () => {
  it("drops the tinted gradient on routes that ask for a plain ground", async () => {
    expect(await backdropAt("/journeys/design")).toBe(false);
  });

  it("keeps the tinted gradient on other journey pages", async () => {
    expect(await backdropAt("/journeys/design/j1")).toBe(true);
  });
});
