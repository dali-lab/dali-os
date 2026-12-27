// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub, useLocation } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isAdmin: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));

import { pickCount, statusCounts } from "~/components/__tests__/filter-bar-helpers";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { getButton, renderDom } from "~/test-utils/render";
import AdminOutboundMessages from "~/admin/routes/admin.outbound-messages";

let where = "";
const message = (over: Record<string, unknown>) => ({
  id: "om-1", channel: "email", target: "ada@example.edu", recipientName: "Ada", subject: "Welcome", eventType: null, purpose: null,
  status: "Pending", attempts: 0, lastError: null, createdAt: "2026-01-01T00:00:00.000Z", sentAt: null, ...over,
});

async function mount(
  search: string,
  over: Record<string, unknown> | (() => Record<string, unknown>),
  action?: () => unknown,
) {
  const Page = () => {
    where = useLocation().search;
    return <ToastProvider><DialogProvider><AdminOutboundMessages /></DialogProvider></ToastProvider>;
  };
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: Page,
      loader: () => ({ messages: [], statusFilter: "", q: "", isAdmin: true, counts: {}, total: 0, matching: 0, page: 1, hasNext: false, ...(typeof over === "function" ? over() : over) }),
      action: action as never,
    },
  ]);
  const { container } = renderDom(<Stub initialEntries={[`/${search}`]} />);
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  return container;
}

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));

it("Clear filters clears the status and the search together", async () => {
  const el = await mount("?status=Dead&q=ada&page=2", { statusFilter: "Dead", q: "ada" });
  expect(el.querySelector("[data-no-results]")).not.toBeNull();
  await act(async () => getButton(el, "Clear filters").click());
  await vi.waitFor(() => expect(where).toBe(""));
});

it("counts a status alone as a filter, and an outbox with no filter as empty", async () => {
  expect((await mount("?status=Dead", { statusFilter: "Dead" })).querySelector("[data-no-results]")).not.toBeNull();
  const empty = await mount("", {});
  expect(empty.querySelector("[data-no-results]")).toBeNull();
  expect(empty.textContent).toContain("No messages yet");
});

it("shows how many failed without opening a filter, and one press lists them", async () => {
  const el = await mount("?page=2", { counts: { Sent: 40, Dead: 3 }, total: 43, matching: 43 });
  expect(statusCounts()).toEqual(["All43", "Pending0", "Sending0", "Sent40", "Failed3", "Cancelled0"]);
  await pickCount("Status", "Failed");
  await vi.waitFor(() => expect(where).toBe("?status=Dead"));
  expect(el.querySelector('[role="group"] [data-meaning="stopped"]')).not.toBeNull();
});

const press = (scope: HTMLElement, label: string) =>
  act(async () => {
    getButton(scope, label).click();
    await new Promise((r) => setTimeout(r, 30));
  });

it("says so and refreshes the row when a canceled message had already gone out", async () => {
  let status = "Pending";
  const el = await mount(
    "",
    () => ({ messages: [message({ status })], counts: { [status]: 1 }, total: 1, matching: 1 }),
    () => {
      status = "Sent";
      return Response.json({ error: "This message already went out or was canceled." }, { status: 409 });
    },
  );
  await press(el, "Cancel send");
  await press(document.querySelector<HTMLElement>("[role=dialog]")!, "Cancel message");
  expect(document.querySelector("[data-toasts]")!.textContent).toContain("This message already went out or was canceled.");
  expect(el.querySelector("li")!.textContent).toContain("StatusSent");
  expect(el.textContent).not.toContain("Cancel send");
});

it("says how many failed messages were re-queued, even when none is left to retry", async () => {
  let dead = 2;
  const el = await mount(
    "",
    () => ({ messages: [message({ status: dead ? "Dead" : "Pending" })], counts: { Dead: dead }, total: 2, matching: 2 }),
    () => {
      dead = 0;
      return { ok: true, count: 2 };
    },
  );
  await press(el, "Retry all failed");
  await press(document.querySelector<HTMLElement>("[role=dialog]")!, "Retry all");
  expect(el.textContent).not.toContain("Retry all failed");
  expect(document.querySelector("[data-toasts]")!.textContent).toContain("2 messages re-queued.");
});
