// @vitest-environment jsdom
import { act } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, it } from "vitest";
import { renderDom } from "~/test-utils/render";
import { CloseDateNotice } from "../CloseDateCard";

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

async function open(url: string) {
  const router = createMemoryRouter([{ path: "/cycle", element: <CloseDateNotice /> }], { initialEntries: [url] });
  const { container } = renderDom(<RouterProvider router={router} />);
  await settle();
  return { router, container };
}

it("says what happened once and takes it out of the address", async () => {
  const { router, container } = await open("/cycle?tab=setup&notice=term-dates-saved&added=2");
  expect(container.textContent).not.toBe("");
  expect(router.state.location.search).toBe("?tab=setup");
  expect(router.state.historyAction).toBe("REPLACE");
});

it("stays closed when the tab changes", async () => {
  const { router, container } = await open("/cycle?tab=setup&notice=term-dates-saved");
  await act(async () => container.querySelector("button")!.click());
  await act(async () => router.navigate("/cycle?tab=decisions"));
  await settle();
  expect(container.textContent).toBe("");
});

it("shows the same message again after another save", async () => {
  const { router, container } = await open("/cycle?tab=setup&notice=term-dates-saved");
  await act(async () => container.querySelector("button")!.click());
  expect(container.textContent).toBe("");
  await act(async () => router.navigate("/cycle?tab=setup&notice=term-dates-saved"));
  await settle();
  expect(container.textContent).not.toBe("");
});
