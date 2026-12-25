// @vitest-environment jsdom
import { act } from "react";
import { RouterProvider, createMemoryRouter, useSearchParams } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { EmailTemplatesAdmin, type AdminEmailRow } from "~/admin/components/EmailTemplatesAdmin";
import { LeaveGuard } from "~/components/leave-guard";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { EMAIL_TEMPLATE_KEYS, emailTemplateDef, type EmailTemplateKey } from "~/email/lib/registry";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";

const [first, second] = EMAIL_TEMPLATE_KEYS as readonly EmailTemplateKey[];
const row = (key: EmailTemplateKey): AdminEmailRow => ({
  key, subject: `About ${key}`, body: "Hi", edited: true, updatedAt: "2026-11-01T00:00:00.000Z", updatedBy: null, versionCount: 1,
});
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const subject = () => [...document.querySelectorAll("label")].find((l) => l.textContent?.startsWith("Subject"))!.querySelector("input")!;
const row2 = () => [...document.querySelectorAll<HTMLElement>("nav button")].find((b) => b.textContent?.startsWith(emailTemplateDef(second!).label))!;

function Page() {
  const [params] = useSearchParams();
  return <EmailTemplatesAdmin rows={[row(first!), row(second!)]} versions={[]} openKey={(params.get("key") as EmailTemplateKey) ?? first!} />;
}

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));

it("asks before another template replaces unsaved wording, and Discard puts it back", async () => {
  const router = createMemoryRouter([{ path: "/", element: <ToastProvider><DialogProvider><Page /><LeaveGuard /></DialogProvider></ToastProvider> }]);
  renderDom(<RouterProvider router={router} />);
  await settle();
  typeInto(subject(), "New words");
  click(row2());
  await settle();
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Save your changes?");
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain(emailTemplateDef(first!).label);
  click(getButton(document, "Keep editing"));
  await settle();
  expect(subject().value).toBe("New words");
  click(getButton(document, "Discard"));
  await settle();
  expect(subject().value).toBe(`About ${first}`);
  click(row2());
  await settle();
  expect(subject().value).toBe(`About ${second}`);
});
