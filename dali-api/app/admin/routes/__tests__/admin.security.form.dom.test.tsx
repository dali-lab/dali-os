// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";
vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isAdmin: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { renderDom } from "~/test-utils/render";
import AdminSecurity from "../admin.security";

describe("block an address", () => {
  it("puts the fields in one row only when the card has room, with Reason taking the rest", async () => {
    const Stub = createRoutesStub([
      { path: "/", loader: () => ({ blocked: [], trusted: [], canEdit: true }), Component: () => <ToastProvider><DialogProvider><AdminSecurity /></DialogProvider></ToastProvider> },
    ]);
    const { container } = renderDom(<Stub />);
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    const reason = container.querySelector<HTMLInputElement>("input[placeholder='Reason']")!;
    expect(reason.closest(".\\@container")).not.toBeNull();
    expect(reason.closest(".flex-col")!.classList.contains("@md:flex-row")).toBe(true);
    expect(container.querySelector(".\\@md\\:flex-1")).not.toBeNull();
  });
});
