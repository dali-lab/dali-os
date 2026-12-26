// @vitest-environment jsdom
import { act, useState, type ReactNode } from "react";
import { RouterProvider, createMemoryRouter, useLoaderData } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  EmailEditorModal,
  EmailTemplatesAdmin,
  type AdminEmailRow,
  type AdminEmailVersion,
} from "~/admin/components/EmailTemplatesAdmin";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { EMAIL_TEMPLATE_KEYS, emailTemplateDef, type EmailTemplateKey } from "~/email/lib/registry";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";

const [first, second] = EMAIL_TEMPLATE_KEYS as readonly EmailTemplateKey[];
const versions: AdminEmailVersion[] = [
  { id: "v2", versionNumber: 2, subject: "Old", body: "Hi", createdAt: "2026-11-01T00:00:00.000Z", author: "Ada" },
  { id: "v1", versionNumber: 1, subject: "First", body: "Hey", createdAt: "2026-10-01T00:00:00.000Z", author: "Ada" },
];
const row = (key: EmailTemplateKey): AdminEmailRow => ({
  key, subject: "Old", body: "Hi", edited: true, updatedAt: "2026-11-01T00:00:00.000Z", updatedBy: null, versionCount: 2,
});
let stored: AdminEmailRow;
let refuse: string | null;

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
const subject = () =>
  [...document.querySelectorAll("label")].find((l) => l.textContent?.startsWith("Subject"))!.querySelector("input")!;
const toasts = () => document.querySelector("[data-toasts]")!.textContent;

async function mount(entry: string, home: ReactNode = null) {
  const wrap = (children: ReactNode) => (
    <ToastProvider>
      <DialogProvider>{children}</DialogProvider>
    </ToastProvider>
  );
  const router = createMemoryRouter(
    [
      { path: "/", element: wrap(home) },
      {
        path: "/core/communications/email",
        HydrateFallback: () => null,
        loader: ({ request }) => ({
          rows: [stored, row(second!)],
          versions,
          openKey: new URL(request.url).searchParams.get("key") ?? first,
        }),
        action: async ({ request }) => {
          const form = await request.formData();
          if (refuse) return { error: refuse };
          const restored = form.get("intent") === "rollback";
          stored = {
            ...stored,
            subject: restored ? "First" : String(form.get("subject")),
            updatedAt: new Date().toISOString(),
          };
          return restored ? { rolledBack: true } : { saved: true };
        },
        Component: function Page() {
          return wrap(<EmailTemplatesAdmin {...(useLoaderData() as Parameters<typeof EmailTemplatesAdmin>[0])} />);
        },
      },
    ],
    { initialEntries: [entry] },
  );
  renderDom(<RouterProvider router={router} />);
  await settle();
}

beforeEach(() => {
  stored = row(first!);
  refuse = null;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

describe("saving an email template", () => {
  it("says it was saved on the page", async () => {
    await mount("/core/communications/email");
    typeInto(subject(), "New words");
    click(getButton(document, "Save changes"));
    await settle();
    expect(toasts()).toContain("Saved. Every send uses it from now on");
    expect(subject().value).toBe("New words");
    expect(document.querySelector("[data-save-bar]")).toBeNull();
  });

  it("says a version was restored and shows its wording", async () => {
    await mount("/core/communications/email");
    click(getButton(document, "Restore"));
    await settle();
    expect(toasts()).toContain("Version restored");
    expect(subject().value).toBe("First");
  });

  it("closes the modal and says it was saved", async () => {
    const Host = () => {
      const [open, setOpen] = useState(true);
      return open ? <EmailEditorModal templateKey={first!} onClose={() => setOpen(false)} /> : null;
    };
    await mount("/", <Host />);
    typeInto(subject(), "New words");
    click(getButton(document, "Save"));
    await settle();
    expect(stored.subject).toBe("New words");
    expect(toasts()).toContain("Saved. Every send uses it from now on");
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("leaves a refused save's error behind when another template opens", async () => {
    refuse = "Too long.";
    await mount("/core/communications/email");
    typeInto(subject(), "New words");
    click(getButton(document, "Save changes"));
    await settle();
    expect(document.querySelector("[data-save-bar]")!.textContent).toContain("Too long.");
    click(getButton(document, "Discard"));
    const label = emailTemplateDef(second!).label;
    click([...document.querySelectorAll("nav button")].find((b) => b.textContent?.startsWith(label))!);
    await settle();
    typeInto(subject(), "Other words");
    expect(document.querySelector("[data-save-bar]")!.textContent).not.toContain("Too long.");
    expect(toasts()).toBe("");
  });
});
