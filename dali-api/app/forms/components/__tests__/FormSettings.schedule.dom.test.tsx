// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { renderToString } from "react-dom/server";
import { hydrateRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({}), useConfirmSubmit: () => () => undefined }));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));

import { FormSettingsView } from "~/forms/components/FormSettings";

const processZone = process.env.TZ;
const posts: Array<Record<string, string>> = [];
let root: Root | undefined;

const tree = () => {
  const router = createMemoryRouter([
    {
      path: "/",
      action: async ({ request }) => {
        posts.push(Object.fromEntries(await request.formData()) as Record<string, string>);
        return { ok: true };
      },
      element: (
        <FormSettingsView
          managing={null} usages={[]} hiringLinks={[]} formId="f1" oneResponsePerMember={false} allowResponseEdit={false}
          remindBeforeClose={false} confirmationMessage={null} sendReceipt={false} audience="Members" hasEmailQuestion={false}
          notifyOnSubmission={false} listed={false} opensAt="2027-01-04T14:00:00.000Z" closesAt="2027-01-16T04:59:00.000Z"
        />
      ),
    },
  ]);
  return <RouterProvider router={router} />;
};

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  posts.length = 0;
  process.env.TZ = processZone;
});

const closes = () => document.querySelector<HTMLElement>("[aria-label^='Closes at']")!;

async function open(serverZone: string, browserZone: string) {
  process.env.TZ = serverZone;
  const html = renderToString(tree());
  process.env.TZ = browserZone;
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = html;
  const errors: unknown[] = [];
  await act(async () => {
    root = hydrateRoot(container, tree(), { onRecoverableError: (e) => errors.push(e) });
  });
  return errors;
}

describe("a form's schedule", () => {
  it("reads the same from the server and in the browser", async () => {
    expect(await open("UTC", "America/New_York")).toEqual([]);
    expect(closes().textContent).toMatch(/Jan 15.*11:59 PM/);
  });

  it("is read and saved on the viewer's clock, whatever the device's zone", async () => {
    await open("UTC", "Asia/Tokyo");
    expect(closes().textContent).toMatch(/Jan 15.*11:59 PM/);
    await act(async () => closes().click());
    await act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "20")!.click());
    await act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === "Save schedule")!.click());
    await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
    expect(posts).toEqual([
      { intent: "update-form-window", id: "f1", opensAt: "2027-01-04T14:00:00.000Z", closesAt: "2027-01-21T04:59:00.000Z" },
    ]);
  });
});
