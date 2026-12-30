// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { PageBarSlotProvider, usePageBarTargetSetters, usePageMenu } from "~/components/shell/page-bar-slot";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { getButton, renderDom } from "~/test-utils/render";

vi.mock("~/hooks/useIsMobile", () => ({ useIsMobile: () => false, useMediaQuery: () => false }));

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "Asia/Tokyo" }));

import { BannerEditor } from "../BannerEditor";

const banner = {
  id: "b1", author: "Ada", name: "Demo day", kind: "Text", mediaUrl: null, videoUrl: null, headline: "Come to demo day", body: "", ctaLabel: "", ctaUrl: "",
  tone: "Accent", everyone: true, roles: [], groupIds: [], trigger: "AppOpen", triggerPath: null, frequency: "EveryOpen", allowSnooze: true, untilFormId: null,
  startsAt: "2020-01-01T00:00:00.000Z", endsAt: "2099-01-01T00:00:00.000Z", published: true,
};
const action = vi.fn();
let hold: Promise<void> | null = null;

function Bar() {
  const { statusRef, actionsRef } = usePageBarTargetSetters();
  const { items } = usePageMenu();
  return (
    <div id="bar">
      <div id="status" ref={statusRef} />
      <div ref={actionsRef} />
      {items.map((i) => i && <button key={i.key} disabled={i.disabled} onClick={() => "onSelect" in i && i.onSelect?.()}>{i.label}</button>)}
    </div>
  );
}

async function mount(existing: unknown, forms: { id: string; name: string; audience: string }[] = []) {
  const Page = () => (
    <ToastProvider><DialogProvider><PageBarSlotProvider><Bar /><BannerEditor data={{ banner: existing, author: "Ada", groups: [], forms, recentMedia: [] } as never} /></PageBarSlotProvider></DialogProvider></ToastProvider>
  );
  const Stub = createRoutesStub([{ path: "/", Component: Page, action: async ({ request }) => { action(Object.fromEntries(await request.formData())); await hold; return null; } }]);
  const { container } = renderDom(<Stub />);
  await act(async () => {});
  return container.querySelector("#bar")!;
}
const saved = () => JSON.parse(action.mock.lastCall![0].banner);

beforeEach(() => {
  action.mockReset();
  hold = null;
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

it("searches a long list of forms, keeping who each one is for", async () => {
  const forms = Array.from({ length: 9 }, (_, i) => ({ id: `f${i}`, name: `Survey ${i}`, audience: "Members" }));
  await mount({ ...banner, untilFormId: "f0" }, forms);
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Form"]')!.click());
  const search = document.querySelector<HTMLInputElement>('[placeholder="Search forms"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "survey 7");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const options = [...document.querySelectorAll<HTMLElement>("[role=option]")];
  expect(options).toHaveLength(1);
  expect(options[0].textContent).toMatch(/^Survey 7.+/);
  await act(async () => options[0].click());
  expect(document.querySelector('[aria-label="Form"]')!.textContent).toBe("Survey 7");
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

it("holds Publish and Delete back while a draft save is on its way", async () => {
  let release = () => {};
  hold = new Promise((r) => (release = r));
  const bar = await mount({ ...banner, published: false });
  await act(async () => getButton(bar, "Save draft").click());
  await act(async () => getButton(bar, "Publish now").click());
  expect(getButton(bar, "Delete banner").disabled).toBe(true);
  await act(async () => release());
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  expect(action).toHaveBeenCalledTimes(1);
  expect(saved()).toMatchObject({ published: false });
  expect(getButton(bar, "Delete banner").disabled).toBe(false);
});

it("says the same times in the summary as in the schedule fields", async () => {
  await mount({ ...banner, startsAt: new Date("2027-01-11T09:00").toISOString(), endsAt: new Date("2027-01-12T17:30").toISOString() });
  const summary = document.querySelector("aside")!.textContent!;
  expect(summary).toMatch(/Jan 11[^,]*, (2027, )?9:00 AM to .*Jan 12[^,]*, (2027, )?5:30 PM/);
});
