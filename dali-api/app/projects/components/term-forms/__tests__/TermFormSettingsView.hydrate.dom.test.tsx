// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act } from "react";
import { renderToString } from "react-dom/server";
import { hydrateRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";

vi.mock("~/forms/components/FormBindingRow", () => ({ FormBindingRow: () => null }));
import { TermFormSettingsView, type TermFormSettingsProps } from "../TermFormSettingsView";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const deviceZone = process.env.TZ;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  process.env.TZ = deviceZone;
});

const props = {
  slot: "intent-to-work",
  slotLabel: "Intent to work",
  term: { id: "t", code: "27W" },
  binding: { formId: "f", formName: "Winter form", published: true, closesAt: "2026-11-22T04:59:00.000Z" },
  state: "open",
  forms: [],
  responded: 0,
  missing: 0,
  gateAudience: null,
  onUndone: () => {},
  onChanged: () => {},
} as unknown as TermFormSettingsProps;

const view = () => (
  <MemoryRouter>
    <ToastProvider>
      <DialogProvider>
        <TermFormSettingsView {...props} />
      </DialogProvider>
    </ToastProvider>
  </MemoryRouter>
);

it.each(["America/New_York", "America/Los_Angeles"])("reads the same close date on the server and on a device in %s", async (zone) => {
  process.env.TZ = "UTC";
  const host = document.createElement("div");
  host.innerHTML = renderToString(view());
  document.body.append(host);
  const closeDate = () => host.querySelector('[aria-label="Close date"]')?.textContent;
  expect(closeDate()).toContain("Nov 21");
  process.env.TZ = zone;
  const errors: string[] = [];
  await act(async () => {
    root = hydrateRoot(host, view(), { onRecoverableError: (e) => errors.push(String(e)) });
  });
  expect(errors).toEqual([]);
  expect(closeDate()).toContain("Nov 21");
});
