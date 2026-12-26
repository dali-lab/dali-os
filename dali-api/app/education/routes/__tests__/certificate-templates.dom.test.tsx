// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), forbidden: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/education/lib/certificate-templates.server", () => ({}));
vi.mock("~/education/lib/certificate-pdf.server", () => ({ templateFieldSizes: vi.fn() }));
vi.mock("~/components/drive/DriveReceivers", () => ({ DriveReceivers: () => null }));

import Page from "../education.certificate-templates";

const field = { key: "studentName", x: 0.5, y: 0.5, fontSize: 24, color: "#1c2b4a", align: "center", bold: false };
const card = (id: string, name: string, over = {}) => ({
  id,
  name,
  isDefault: false,
  usedBy: 0,
  fields: [field],
  sizes: [24],
  bgWidth: 800,
  bgHeight: 600,
  bgUrl: "https://x.test/bg.png",
  ...over,
});

async function show(templates: unknown[], url = "/") {
  const posts: Record<string, unknown>[] = [];
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: Page,
      loader: () => ({ templates }),
      HydrateFallback: () => null,
      action: async ({ request }) => {
        posts.push(Object.fromEntries(await request.formData()));
        return { ok: true };
      },
    },
  ]);
  renderDom(
    <DialogProvider>
      <Stub initialEntries={[url]} />
    </DialogProvider>,
  );
  await settle();
  return posts;
}
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const cards = () => [...document.querySelectorAll("article")];
const press = async (el?: Element | null) => {
  await act(async () => (el as HTMLElement).click());
  await settle();
};
const item = (label: string) => [...document.querySelectorAll("[role=menuitem]")].find((i) => i.textContent?.trim() === label);
const menu = (name: string) => press(document.querySelector(`button[aria-label="Actions for ${name}"]`));

describe("Certificate templates", () => {
  const list = [card("t1", "Standard", { isDefault: true, usedBy: 9 }), card("t2", "Miniseries", { usedBy: 1 }), card("t3", "Skillshop")];

  it("shows each template as it will look, with how many courses use it", async () => {
    await show(list);
    expect(cards().map((c) => c.querySelector("h2")!.textContent)).toEqual(["StandardDefault", "Miniseries", "Skillshop"]);
    expect(cards()[0]!.textContent).toContain("Ada Lovelace");
    expect(cards()[0]!.textContent).toContain("Used by 9 courses");
    expect(cards()[0]!.textContent).toContain("Default");
    expect(cards()[1]!.textContent).toContain("Used by 1 course");
    expect(cards()[2]!.textContent).toContain("Not used yet");
    expect(cards()[1]!.querySelector("a")!.getAttribute("href")).toBe("/education/certificate-templates/t2");
  });

  it("sets or stops the default from the menu", async () => {
    const posts = await show(list);
    await menu("Miniseries");
    await press(item("Set as default"));
    await menu("Standard");
    await press(item("Stop using as default"));
    expect(posts).toEqual([{ intent: "set-default", templateId: "t2" }, { intent: "clear-default" }]);
  });

  it("asks before deleting", async () => {
    const posts = await show(list);
    await menu("Skillshop");
    await press(item("Delete template"));
    expect(posts).toEqual([]);
    await press([...document.querySelectorAll("[role=dialog] button")].find((b) => b.textContent === "Delete"));
    expect(posts).toEqual([{ intent: "delete-template", templateId: "t3" }]);
  });

  it("previews one at full size", async () => {
    await show(list);
    await menu("Miniseries");
    await press(item("Preview"));
    expect(document.querySelector("[role=dialog]")!.textContent).toContain("Ada Lovelace");
  });

  it("finds one by name, and says when none match", async () => {
    await show(list, "/?q=mini");
    expect(cards()).toHaveLength(1);
    document.body.innerHTML = "";
    await show(list, "/?q=zzz");
    expect(document.body.textContent).toContain("No templates match");
  });

  it("says where to fix a template with no picture", async () => {
    await show([card("t1", "Standard", { bgUrl: null })]);
    expect(cards()[0]!.textContent).toContain("No picture. Restore or replace its background in Drive.");
  });

  it("starts with one button when there are none", async () => {
    await show([]);
    expect(document.body.textContent).toContain("No certificate templates yet");
    expect([...document.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Upload background"]);
  });
});
