// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { MemoryRouter } from "react-router";

const h = vi.hoisted(() => ({ fetcher: { state: "idle", data: undefined as unknown, submit: vi.fn() } }));
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useFetcher: () => h.fetcher,
}));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn() }) }));
vi.mock("~/hiring/components/ApplicationTracker", () => ({ DomainApplicationCard: () => null }));

import { click, getButton, renderDom } from "~/test-utils/render";
import { InternalCyclePortalView } from "~/hiring/components/InternalCyclePortalView";

const element = () =>
  createElement(
    MemoryRouter,
    null,
    createElement(InternalCyclePortalView, {
      data: {
        reason: "ok",
        showDomainPicker: false,
        portalPath: "/core/c1",
        viewerTimeZone: "America/New_York",
        cycle: { id: "c1", name: "Core", currentStatus: "Open", deadline: null, formVersionId: "f", questions: [], targetDomains: [] },
        contextDomains: [],
        draft: null,
        tracker: null,
      } as never,
      copy: { heading: "Core" } as never,
    }),
  );
const text = () => document.body.textContent ?? "";

describe("InternalCyclePortalView form", () => {
  it("drops a refused submit's error once a draft saves", () => {
    h.fetcher.data = { error: "Please answer all required questions." };
    const view = renderDom(element());
    expect(text()).toContain("Please answer all required questions.");

    click(getButton(document.body, "Save draft"));
    h.fetcher.state = "submitting";
    view.rerender(element());
    expect(text()).not.toContain("Please answer all required questions.");

    h.fetcher.state = "idle";
    h.fetcher.data = { saved: true };
    view.rerender(element());
    expect(text()).toContain("Draft saved.");
    expect(text()).not.toContain("Please answer all required questions.");
  });
});
