// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/terms", () => ({ resolveTermFilter: vi.fn() }));
vi.mock("~/education/lib/access.server", () => ({ redirectNonMemberToPortalEducation: vi.fn() }));
vi.mock("~/education/lib/ce-credits.server", () => ({
  ceSessionsForTerm: vi.fn(),
  complianceForTerm: vi.fn(),
  remindNonCompliant: vi.fn(),
  saveCeEdit: vi.fn(),
  myCeStatus: vi.fn(),
  submitReflection: vi.fn(),
}));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));

import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import CECompliance from "../education.compliance";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = {
  userId: "u1",
  name: "Ada Lovelace",
  photoUrl: null,
  attended: [],
  grants: [],
  reflection: { id: "r1", sessionId: null, body: "Learned a lot", updatedAt: "2026-11-01T00:00:00.000Z" },
  completion: null,
  note: null,
  earnedFrom: "none",
  state: "credit_due",
  credits: 0,
  compliant: false,
};

const data = (over: Record<string, unknown>) => ({
  terms: [{ id: "t1", code: "26F" }],
  selected: "t1",
  termId: "t1",
  termCode: "26F",
  q: "",
  page: 1,
  pageCount: 1,
  rows: [row],
  total: 1,
  shown: 1,
  completed: 0,
  needSession: 1,
  needReflection: 0,
  offerings: [],
  editing: null,
  viewing: null,
  ...over,
});

let container: HTMLDivElement;
let root: Root;

async function render(loaderData: ReturnType<typeof data>) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(CECompliance))),
      loader: () => loaderData,
    },
  ]);
  await act(async () => root.render(createElement(Stub)));
  await act(async () => {});
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const dialog = (titleId: string) => document.querySelector<HTMLElement>(`[role="dialog"][aria-labelledby="${titleId}"]`);

describe("CE compliance modals", () => {
  it("opens the edit modal as a floating overlay, not inline below the table", async () => {
    await render(data({ editing: row }));
    const overlay = dialog("edit-ce-title");
    expect(overlay).not.toBeNull();
    expect(overlay!.className).toContain("fixed");
    expect(overlay!.className).toContain("inset-0");
    expect(overlay!.firstElementChild!.className).toContain("max-w-[480px]");
  });

  it("opens the reflection modal as a floating overlay", async () => {
    await render(data({ viewing: row }));
    const overlay = dialog("ce-response-title");
    expect(overlay).not.toBeNull();
    expect(overlay!.className).toContain("fixed");
    expect(overlay!.className).toContain("inset-0");
  });
});

describe("CE compliance table", () => {
  const pill = () => container.querySelector("tbody tr td:nth-child(2)")!.textContent;
  const grant = { id: "g1", reason: "Async CEC check-in" };

  it("shows Not yet for a member with a credit but no reflection", async () => {
    await render(data({ rows: [{ ...row, grants: [grant], reflection: null, state: "reflection_due", credits: 1 }] }));
    expect(pill()).toContain("Not yet");
  });

  it("shows Met once the reflection is in and the credit is complete", async () => {
    await render(data({ rows: [{ ...row, grants: [grant], state: "auto", credits: 1, compliant: true }] }));
    expect(pill()).toContain("Met");
  });
});
