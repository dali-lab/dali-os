// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { expect, it, vi } from "vitest";
import { SettingsSection } from "~/components/settings/SettingsSection";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/settings-page.server", () => ({ loadSettingsPageData: vi.fn() }));
vi.mock("~/components/os-section", () => ({ OsTabStrip: () => <nav /> }));

import SettingsLayout from "../settings";

it.each(["general", "connections", "security", "notifications", "developer"])("keeps %s to the reading width, starting left", async (tab) => {
  const Stub = createRoutesStub([
    { path: "/settings", Component: SettingsLayout, loader: () => ({ canUseDeveloper: true }), children: [{ path: tab, Component: () => <p id="tab">x</p> }] },
  ]);
  const { container } = renderDom(<Stub initialEntries={[`/settings/${tab}`]} />);
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const column = container.querySelector("#tab")!.parentElement!;
  expect(column.className).toContain("max-w-reading");
  expect(column.className).not.toContain("mx-auto");
});

it("stacks a section's explanation above its controls", () => {
  const { container } = renderDom(<SettingsSection id="a" title="Calendar" description="How it opens." action={<button>Add</button>}><p>fields</p></SettingsSection>);
  expect(container.querySelector("section")!.className).toContain("flex-col");
  expect(container.innerHTML).not.toContain("grid-cols");
  expect(container.textContent).toBe("CalendarHow it opens.Addfields");
});
