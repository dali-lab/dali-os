// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { click, getButton, renderDom } from "~/test-utils/render";

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));

import { ApplicationEventsCard } from "./ApplicationEventsCard";

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));

it("creates an event in a dialog, so the list never moves", async () => {
  const Page = () => <ApplicationEventsCard cycleId="c1" events={[]} announcementTemplateBound recipientCount={3} checkIns={{}} />;
  const Stub = createRoutesStub([{ path: "/", Component: Page }]);
  const { container } = renderDom(<ToastProvider><DialogProvider><Stub /></DialogProvider></ToastProvider>);
  await act(async () => {});
  click(getButton(container, "New event"));
  const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
  expect(dialog.querySelector("form")).not.toBeNull();
  expect(container.querySelector("form")).toBeNull();
  expect(container.textContent).toContain("No events yet");
  click(getButton(dialog, "Cancel"));
  expect(document.querySelector("[role=dialog]")).toBeNull();
});
