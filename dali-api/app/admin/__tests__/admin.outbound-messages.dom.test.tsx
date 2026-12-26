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
async function mount(search: string, over: Record<string, unknown>) {
  const Page = () => {
    where = useLocation().search;
    return <ToastProvider><DialogProvider><AdminOutboundMessages /></DialogProvider></ToastProvider>;
  };
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: Page,
      loader: () => ({ messages: [], statusFilter: "", q: "", isAdmin: true, counts: {}, total: 0, matching: 0, page: 1, hasNext: false, ...over }),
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
