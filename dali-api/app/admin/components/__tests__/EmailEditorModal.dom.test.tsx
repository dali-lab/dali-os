// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { AdminEmailRow, AdminEmailVersion } from "~/admin/components/EmailTemplatesAdmin";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const submit = vi.fn();
const load = vi.fn();
const toastSuccess = vi.fn();
const toastError = vi.fn();
let fetcherData: Record<string, unknown>;
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ success: toastSuccess, error: toastError }) }));
vi.mock("react-router", () => ({
  useFetcher: () => ({ state: "idle", data: fetcherData, submit, load, Form: "form" }),
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
}));

const { EmailEditorModal } = await import("~/admin/components/EmailTemplatesAdmin");
const { EMAIL_TEMPLATE_KEYS } = await import("~/email/lib/registry");

const key = EMAIL_TEMPLATE_KEYS[0]!;
const row: AdminEmailRow = {
  key,
  subject: "Hello {{firstName}}",
  body: "Welcome aboard.",
  edited: true,
  updatedAt: "2026-11-01T00:00:00.000Z",
  updatedBy: "Ada Lovelace",
  versionCount: 1,
};

let container: HTMLDivElement;
let root: Root;
const onClose = vi.fn();

function render(response?: Record<string, unknown>) {
  fetcherData = { rows: [row], versions: [] };
  act(() => root.render(createElement(EmailEditorModal, { templateKey: key, onClose })));
  if (!response) return;
  fetcherData = { ...fetcherData, ...response };
  act(() => root.render(createElement(EmailEditorModal, { templateKey: key, onClose })));
}

const previewDoc = () => document.querySelector<HTMLIFrameElement>('iframe[title="Email message"]')!.contentDocument!;

function button(name: string) {
  const el = [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
  );
  if (!el) throw new Error(`no button ${name}`);
  return el as HTMLButtonElement;
}

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("EmailEditorModal", () => {
  it("loads the template from the Core email route", () => {
    render();
    expect(load).toHaveBeenCalledWith(`/core/communications/email?key=${encodeURIComponent(key)}`);
  });

  it("sends a test with the send-test intent, not save", () => {
    render();
    act(() => button("Send test").click());
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith(
      { intent: "send-test", key, subject: row.subject, body: row.body, stay: "1" },
      { method: "post", action: "/core/communications/email" },
    );
  });

  it("keeps Save disabled until the copy changes", () => {
    render();
    expect(button("Save").disabled).toBe(true);
  });

  it("confirms a test send and stays open", () => {
    render({ testSent: true });
    expect(toastSuccess).toHaveBeenCalledWith("Test sent to your DALI email");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes after a save", () => {
    render({ saved: true });
    expect(toastSuccess).toHaveBeenCalledWith("Saved. Every send uses it from now on");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows a server error as a toast", () => {
    render({ error: "Your account has no DALI email address on file." });
    expect(toastError).toHaveBeenCalledWith("Your account has no DALI email address on file.");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes from the close button", () => {
    render();
    act(() => button("Close").click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("previews the email as it sends, in the frame with the subject as the headline", () => {
    render();
    const doc = previewDoc();
    expect(doc.querySelector(".mf-card")).not.toBeNull();
    expect(doc.querySelector("h1")?.textContent).toBe("Hello Alex");
    expect(doc.body.textContent).toContain("Welcome aboard.");
    expect(document.body.textContent).toContain("Subject: Hello Alex");
  });

  it("lays the preview out like the sent letter, with details and buttons", () => {
    fetcherData = {
      rows: [{ ...row, body: 'When: Monday\nWhere: Pod Appa\n\n<a href="https://x.edu">Schedule your interview</a>' }],
      versions: [],
    };
    act(() => root.render(createElement(EmailEditorModal, { templateKey: key, onClose })));
    const doc = previewDoc();
    expect(doc.querySelector(".mf-tint")?.textContent).toContain("Pod Appa");
    expect(doc.querySelector('a[href="https://x.edu"]')?.closest("td")?.getAttribute("bgcolor")).toBe("#2f5fb5");
  });

  it("labels the dialog with the template name", () => {
    render();
    const dialog = document.querySelector('[role="dialog"]')!;
    const title = document.getElementById(dialog.getAttribute("aria-labelledby")!);
    expect(title?.tagName).toBe("H2");
    expect(title?.textContent?.trim().length).toBeGreaterThan(0);
  });

  describe("with this cycle's values", () => {
    const waitlisted = "hiring:decision:Waitlisted" as const;
    const waitRow = { ...row, key: waitlisted, subject: "Waitlist", body: "Reply by {{respondBy}}" };
    function renderWaitlisted(sample?: Record<string, string>) {
      fetcherData = { rows: [waitRow], versions: [] };
      act(() => root.render(createElement(EmailEditorModal, { templateKey: waitlisted, onClose, sample })));
    }

    it("previews with them", () => {
      renderWaitlisted({ respondBy: "Friday, January 8, 2027" });
      expect(previewDoc().body.textContent).toContain("Reply by Friday, January 8, 2027");
      expect(document.body.textContent).toContain("Preview with this cycle's dates and sample values");
    });

    it("sends them with a test", () => {
      renderWaitlisted({ respondBy: "Friday, January 8, 2027" });
      act(() => button("Send test").click());
      expect(submit.mock.calls[0]![0]).toMatchObject({
        intent: "send-test",
        sample: JSON.stringify({ respondBy: "Friday, January 8, 2027" }),
      });
    });

    it("sends no sample without them", () => {
      renderWaitlisted();
      act(() => button("Send test").click());
      expect(submit.mock.calls[0]![0]).not.toHaveProperty("sample");
      expect(previewDoc().body.textContent).toContain("Reply by Monday, June 8, 2026");
    });
  });

  describe("version history", () => {
    const versions: AdminEmailVersion[] = [
      { id: "v3", versionNumber: 3, subject: row.subject!, body: row.body!, createdAt: "2026-12-02T15:00:00.000Z", author: "Ada Lovelace" },
      { id: "v2", versionNumber: 2, subject: "Second {{firstName}}", body: "The second draft.", createdAt: "2026-12-02T14:00:00.000Z", author: "Ada Lovelace" },
      { id: "v1", versionNumber: 1, subject: "First pass", body: "The first draft.", createdAt: "2026-12-01T14:00:00.000Z", author: "Grace Hopper" },
    ];
    function renderHistory(r: AdminEmailRow = row) {
      fetcherData = { rows: [r], versions };
      act(() => root.render(createElement(EmailEditorModal, { templateKey: key, onClose })));
    }
    const historyRow = (n: number) =>
      [...document.querySelectorAll('section[aria-label="Version history"] li')].find((li) =>
        li.textContent?.startsWith(`v${n}`),
      )!;
    const rowButton = (n: number, name: string) =>
      [...historyRow(n).querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
      ) as HTMLButtonElement;
    const viewButton = (n: number) => rowButton(n, `Preview v${n}`);
    const banner = () => document.querySelector('section[aria-label="Preview"] [role="status"]');

    it("offers preview and Restore on past versions and neither on the current one", () => {
      renderHistory();
      expect(historyRow(3).textContent).toContain("Current");
      expect(historyRow(3).querySelector("button")).toBeNull();
      expect(viewButton(2)).toBeDefined();
      expect(rowButton(2, "Restore")).toBeDefined();
      expect(viewButton(1)).toBeDefined();
    });

    it("previews a past version with sample values and says which one is showing", () => {
      renderHistory();
      act(() => viewButton(2).click());
      expect(previewDoc().body.textContent).toContain("The second draft.");
      expect(document.body.textContent).toContain("Subject: Second Alex");
      expect(banner()?.textContent).toContain("Showing v2");
      expect(banner()?.textContent).toContain("Ada Lovelace");
      expect(viewButton(2).getAttribute("aria-pressed")).toBe("true");
    });

    it("leaves the edit fields alone while viewing", () => {
      renderHistory();
      act(() => viewButton(1).click());
      const subjectInput = document.querySelector<HTMLInputElement>("input")!;
      expect(subjectInput.value).toBe(row.subject);
      expect(button("Save").disabled).toBe(true);
    });

    it("switches between versions and back to current", () => {
      renderHistory();
      act(() => viewButton(2).click());
      act(() => viewButton(1).click());
      expect(previewDoc().body.textContent).toContain("The first draft.");
      expect(viewButton(2).getAttribute("aria-pressed")).toBe("false");
      act(() => button("Back to current").click());
      expect(banner()).toBeNull();
      expect(previewDoc().body.textContent).toContain("Welcome aboard.");
    });

    it("goes back to current when the viewed version is clicked again", () => {
      renderHistory();
      act(() => viewButton(2).click());
      act(() => viewButton(2).click());
      expect(banner()).toBeNull();
      expect(previewDoc().body.textContent).toContain("Welcome aboard.");
    });

    it("restores the viewed version from the preview", () => {
      renderHistory();
      act(() => viewButton(2).click());
      const form = button("Restore this version").closest("form")!;
      const fields = Object.fromEntries(
        [...form.querySelectorAll<HTMLInputElement>("input[type=hidden]")].map((i) => [i.name, i.value]),
      );
      expect(fields).toEqual({ intent: "rollback", key, versionId: "v2", stay: "1" });
      expect(form.getAttribute("action")).toBe("/core/communications/email");
    });

    it("restores from the row with that row's version", () => {
      renderHistory();
      const form = rowButton(1, "Restore").closest("form")!;
      expect(form.querySelector<HTMLInputElement>('input[name="versionId"]')?.value).toBe("v1");
    });

    it("lets the latest version be viewed and restored once the email is turned off", () => {
      renderHistory({ ...row, subject: null, body: null, edited: false, updatedAt: null });
      expect(historyRow(3).textContent).not.toContain("Current");
      act(() => viewButton(3).click());
      expect(previewDoc().body.textContent).toContain("Welcome aboard.");
      expect(rowButton(3, "Restore")).toBeDefined();
    });
  });
});
