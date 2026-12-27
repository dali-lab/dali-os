// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isAdmin: vi.fn() }));
vi.mock("~/lib/gmail-integration.server", () => ({ listSenderIntegrations: vi.fn() }));
vi.mock("~/email/lib/categories.server", () => ({ CATEGORY_INTENTS: [] }));
vi.mock("~/email/components/InboxCategoriesSection", () => ({ InboxCategoriesSection: () => null }));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));

import EmailSendersAdmin from "../routes/admin.email-senders";

const sender = {
  purpose: "Hiring", label: "Hiring", description: "", integrationId: "s1", sendAsEmail: "hiring@example.edu",
  linkedAt: "2026-01-01T12:00:00Z", lastUsedAt: "2026-01-01T12:00:00Z", syncError: null, readsInbox: true,
  hostsMeet: true, dailyCap: 50, todayCount: 1, capped: false, fallbackEmail: null,
};

it("focuses the cap from its label, and leaves the tip outside it", async () => {
  const Stub = createRoutesStub([
    {
      path: "/",
      HydrateFallback: () => null,
      loader: () => ({ senders: [sender], inboxCategories: [], isAdmin: true }),
      Component: () => (
        <ToastProvider>
          <DialogProvider>
            <EmailSendersAdmin />
          </DialogProvider>
        </ToastProvider>
      ),
    },
  ]);
  const { container } = renderDom(<Stub />);
  await act(async () => {});
  const label = [...container.querySelectorAll("label")].find((l) => l.textContent?.startsWith("Daily cap"))!;
  expect(label.querySelector("button")).toBeNull();
  expect(label.control).toBe(container.querySelector('input[name="dailyCap"]'));
});
