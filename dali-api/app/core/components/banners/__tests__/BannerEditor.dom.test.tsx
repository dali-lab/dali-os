// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { PageBarSlotProvider, usePageBarTargetSetters, usePageMenu } from "~/components/shell/page-bar-slot";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { getButton, renderDom } from "~/test-utils/render";

vi.mock("~/hooks/useIsMobile", () => ({ useIsMobile: () => false, useMediaQuery: () => false }));

import { BannerEditor } from "../BannerEditor";

const banner = {
  id: "b1", author: "Ada", name: "Demo day", kind: "Text", mediaUrl: null, videoUrl: null, headline: "Come to demo day", body: "", ctaLabel: "", ctaUrl: "",
  tone: "Accent", everyone: true, roles: [], groupIds: [], trigger: "AppOpen", triggerPath: null, frequency: "EveryOpen", allowSnooze: true, untilFormId: null,
  startsAt: "2020-01-01T00:00:00.000Z", endsAt: "2099-01-01T00:00:00.000Z", published: true,
};
const action = vi.fn();

function Bar() {
  const { statusRef, actionsRef } = usePageBarTargetSetters();
  const { items } = usePageMenu();
  return (
    <div id="bar">
      <div id="status" ref={statusRef} />
      <div ref={actionsRef} />
      {items.map((i) => i && <button key={i.key} onClick={() => "onSelect" in i && i.onSelect?.()}>{i.label}</button>)}
    </div>
  );
}

async function mount(existing: unknown) {
  const Page = () => (
    <ToastProvider><DialogProvider><PageBarSlotProvider><Bar /><BannerEditor data={{ banner: existing, author: "Ada", groups: [], forms: [], recentMedia: [] } as never} /></PageBarSlotProvider></DialogProvider></ToastProvider>
  );
  const Stub = createRoutesStub([{ path: "/", Component: Page, action: async ({ request }) => { action(Object.fromEntries(await request.formData())); return null; } }]);
  const { container } = renderDom(<Stub />);
  await act(async () => {});
  return container.querySelector("#bar")!;
}
const saved = () => JSON.parse(action.mock.lastCall![0].banner);

beforeEach(() => {
  action.mockReset();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

it("shows a live banner's state in the page bar, saves it live, and unpublishes it", async () => {
  const bar = await mount(banner);
  expect(bar.querySelector("#status")!.textContent).toBe("Live");
  await act(async () => getButton(bar, "Save changes").click());
  expect(saved()).toMatchObject({ name: "Demo day", published: true });
  await act(async () => getButton(bar, "Unpublish").click());
  expect(saved()).toMatchObject({ published: false });
});

it("starts a new banner as a draft with nothing to delete, and keeps it a draft on Save draft", async () => {
  const bar = await mount(null);
  expect(bar.querySelector("#status")!.textContent).toBe("Draft");
  expect(bar.textContent).not.toContain("Delete banner");
  await act(async () => getButton(bar, "Save draft").click());
  expect(saved()).toMatchObject({ published: false });
});

it("deletes only after asking", async () => {
  const bar = await mount(banner);
  await act(async () => getButton(bar, "Delete banner").click());
  expect(action).not.toHaveBeenCalled();
  await act(async () => getButton(document.querySelector("[role=dialog]")!, "Delete").click());
  expect(action).toHaveBeenCalledWith({ intent: "delete" });
});

it("picks the banner's color from one switch", async () => {
  await mount(banner);
  const colors = [...document.querySelectorAll<HTMLElement>('[role=radiogroup][aria-label="Color"] [role=radio]')];
  expect(colors.length).toBeGreaterThan(1);
  expect(colors.filter((c) => c.getAttribute("aria-checked") === "true")).toHaveLength(1);
  const other = colors.find((c) => c.getAttribute("aria-checked") !== "true")!;
  await act(async () => other.click());
  expect(other.getAttribute("aria-checked")).toBe("true");
});
