// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub, useLoaderData, useLocation } from "react-router";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";

const prisma = vi.hoisted(() => ({
  term: { findMany: vi.fn() },
  staffingCycle: { findMany: vi.fn(), findUnique: vi.fn() },
  staffingCycleFormBinding: { findFirst: vi.fn() },
  formVersion: { findFirst: vi.fn() },
  formSubmission: { findMany: vi.fn() },
  domain: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma }));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  redirectToPortalUnlessLabMember: vi.fn(),
}));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({
  canViewStaffing: vi.fn(),
  canManageStaffing: vi.fn(),
  currentTerm: vi.fn(),
}));
vi.mock("~/lib/terms", () => ({ resolveTermFilter: vi.fn() }));
vi.mock("~/admin/lib/eligibility.server", () => ({
  applyEligibilityWithNotify: vi.fn(),
}));
vi.mock("~/projects/lib/staffing-cycle", () => ({ ensureStaffingCycle: vi.fn() }));
vi.mock("~/projects/lib/intent-validation", () => ({ resyncIntentSets: vi.fn() }));
vi.mock("~/projects/lib/form-slots", () => ({
  getSlotBinding: vi.fn(),
  isGateAudience: vi.fn(),
  setSlotBinding: vi.fn(),
  setSlotColumnMapping: vi.fn(),
  setSlotGate: vi.fn(),
}));
vi.mock("~/projects/lib/submission-view.server", () => ({
  buildSubmissionView: vi.fn(),
}));
vi.mock("~/components/ui/toast", () => ({
  useToast: () => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), info: vi.fn() }),
  useOptionalToast: () => null,
}));
vi.mock("~/components/ui/dialog", () => ({
  useDialog: () => ({ confirm: vi.fn(), prompt: vi.fn() }),
  useConfirmSubmit: () => () => undefined,
}));

import { requireAuth, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { canManageStaffing, canViewStaffing, currentTerm } from "~/lib/roles";
import { resolveTermFilter } from "~/lib/terms";
import { ALL_TERMS } from "~/lib/terms.shared";
import { ensureStaffingCycle } from "~/projects/lib/staffing-cycle";
import { getSlotBinding } from "~/projects/lib/form-slots";
import { buildSubmissionView } from "~/projects/lib/submission-view.server";
import { loadSlotBoard, type SlotBoardLoad } from "~/projects/lib/slot-board-page.server";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import { StaffingBoardPage } from "~/projects/components/StaffingBoardPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FALL = { id: "t-26f", code: "26F", isCurrent: true };
const SPRING = { id: "t-26s", code: "26S", isCurrent: false };
const TERMS = [FALL, SPRING];

const BINDING = {
  formId: "form-1",
  formName: "Staffing form",
  published: true,
  publicToken: null,
  updatedAt: "2026-10-01T00:00:00.000Z",
  mapping: null,
  gateAudience: null,
  gateAudienceGroupId: null,
};
const row = (
  userId: string,
  name: string,
  domainIds: string[],
  cells: Record<string, string> = {},
) => ({
  userId,
  name,
  email: `${userId}@example.edu`,
  domainIds,
  cells,
  detailFields: [],
});

const BOARDS = [
  { name: "Intent to work", path: "/core/term-forms/intent-to-work", slot: "intent-to-work" },
  { name: "Project bids", path: "/core/term-forms/project-bids", slot: "project-bids" },
  { name: "Level up", path: "/core/term-forms/level-up", slot: "level-up" },
] as const;

function Board({ name, slot }: (typeof BOARDS)[number]) {
  const data = useLoaderData() as SlotBoardLoad;
  return (
    <StaffingBoardPage
      data={data}
      slot={slot}
      label={name}
      emptyLabel="No responses yet."
      termForm={{ adding: false, onAddClose: () => {} }}
    />
  );
}

let container: HTMLDivElement;
let root: Root;
let search = "";

function LocationProbe() {
  search = useLocation().search;
  return null;
}

async function mount(board: (typeof BOARDS)[number], entry: string = board.path) {
  const Stub = createRoutesStub([
    {
      path: board.path,
      loader: ({ request }) => loadSlotBoard(request, board.slot, { withTermColumns: true }),
      shouldRevalidate: (args) => skipClientOnlySearchChange(args, ["term"]),
      Component: () =>
        createElement(
          SidePanelSlotProvider,
          null,
          createElement("div", null, createElement(Board, board), createElement(LocationProbe)),
        ),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: [entry] })));
  await act(async () => {});
}

const domainPicker = () =>
  document.querySelector<HTMLButtonElement>("button[aria-label='Filter by domain']");

const text = () => document.body.textContent ?? "";

async function pick(label: string, trigger: () => HTMLElement | null) {
  await act(async () => {
    trigger()!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const option = Array.from(
    document.querySelectorAll<HTMLElement>("[role='option']"),
  ).find((o) => o.textContent?.includes(label));
  await act(async () => {
    option!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {});
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: "u1" },
  } as never);
  vi.mocked(redirectToPortalUnlessLabMember).mockResolvedValue(null as never);
  vi.mocked(canViewStaffing).mockResolvedValue(true);
  vi.mocked(canManageStaffing).mockResolvedValue(true);
  vi.mocked(currentTerm).mockResolvedValue(FALL as never);
  vi.mocked(resolveTermFilter).mockImplementation(async (request) => {
    const param = new URL(request.url).searchParams.get("term");
    const isAll = param === ALL_TERMS;
    const termId = isAll ? null : (param ?? FALL.id);
    return {
      terms: TERMS,
      selected: isAll ? ALL_TERMS : termId!,
      termId,
      termIds: termId ? [termId] : null,
      isAll,
      isUpcoming: false,
    };
  });
  vi.mocked(ensureStaffingCycle).mockImplementation(
    async (termId, termCode) =>
      ({ id: `cycle-${termId}`, name: `${termCode} Staffing` }) as never,
  );
  vi.mocked(getSlotBinding).mockResolvedValue(null as never);
  vi.mocked(buildSubmissionView).mockResolvedValue({
    rows: [],
    tableColumns: [],
  } as never);
  prisma.term.findMany.mockResolvedValue(TERMS);
  prisma.staffingCycle.findMany.mockResolvedValue([
    { id: "cycle-t-26f" },
    { id: "cycle-t-26s" },
  ]);
  prisma.formSubmission.findMany.mockResolvedValue([]);
  prisma.domain.findMany.mockResolvedValue([
    { id: "d-design", displayName: "Design" },
    { id: "d-eng", displayName: "Engineering" },
  ]);
  prisma.formVersion.findFirst.mockResolvedValue({ questions: [] });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe.each(BOARDS)("$name term", (board) => {
  it("reads the term in the URL", async () => {
    await mount(board, `${board.path}?term=${SPRING.id}`);
    expect(ensureStaffingCycle).toHaveBeenLastCalledWith("t-26s", "26S");
    expect(vi.mocked(buildSubmissionView).mock.lastCall?.[0]).toMatchObject({ cycleIds: ["cycle-t-26s"] });
  });

  it("reads every cycle for all terms", async () => {
    await mount(board, `${board.path}?term=${ALL_TERMS}`);
    expect(vi.mocked(buildSubmissionView).mock.lastCall?.[0]).toMatchObject({
      cycleIds: ["cycle-t-26f", "cycle-t-26s"],
    });
  });

  it("says so when there is no term to show", async () => {
    vi.mocked(currentTerm).mockResolvedValue(null as never);
    vi.mocked(resolveTermFilter).mockResolvedValue({ terms: [], selected: "", termId: null, isAll: false } as never);
    await mount(board);
    expect(text()).toContain("No active staffing term right now.");
  });
});

describe.each(BOARDS)("$name domain filter", (board) => {
  beforeEach(() => {
    vi.mocked(getSlotBinding).mockResolvedValue(BINDING as never);
    vi.mocked(buildSubmissionView).mockResolvedValue({
      rows: [row("ada", "Ada Example", ["d-design"]), row("grace", "Grace Example", ["d-eng"])],
      tableColumns: [],
    } as never);
  });

  it("lists every domain and starts on All domains", async () => {
    await mount(board);
    expect(domainPicker()?.textContent).toContain("All domains");
    expect(text()).toContain("Ada Example");
    expect(text()).toContain("Grace Example");
  });

  it("keeps only members eligible in the picked domain", async () => {
    await mount(board);
    await pick("Engineering", domainPicker);
    expect(domainPicker()?.textContent).toContain("Engineering");
    expect(text()).not.toContain("Ada Example");
    expect(text()).toContain("Grace Example");
  });

  it("filters client side without reloading the board", async () => {
    await mount(board);
    const loads = vi.mocked(buildSubmissionView).mock.calls.length;
    await pick("Design", domainPicker);
    expect(vi.mocked(buildSubmissionView).mock.calls.length).toBe(loads);
  });

  it("saves the picked domain in the URL", async () => {
    await mount(board);
    await pick("Engineering", domainPicker);
    expect(new URLSearchParams(search).get("domain")).toBe("d-eng");
  });

  it("opens on the domain in the URL", async () => {
    await mount(board, `${board.path}?domain=d-eng`);
    expect(domainPicker()?.textContent).toContain("Engineering");
    expect(text()).not.toContain("Ada Example");
    expect(text()).toContain("Grace Example");
  });
});

describe.each(BOARDS)("$name search and column filters in the URL", (board) => {
  beforeEach(() => {
    vi.mocked(getSlotBinding).mockResolvedValue(BINDING as never);
    vi.mocked(buildSubmissionView).mockResolvedValue({
      rows: [
        row("ada", "Ada Example", ["d-design"], { status: "Yes" }),
        row("grace", "Grace Example", ["d-eng"], { status: "No" }),
      ],
      tableColumns: [{ key: "status", label: "Status" }],
    } as never);
  });

  const searchBox = () =>
    document.querySelector<HTMLInputElement>("input[aria-label='Search submissions']")!;

  async function type(value: string) {
    const input = searchBox();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  it("opens on the search in the URL", async () => {
    await mount(board, `${board.path}?q=grace`);
    expect(searchBox().value).toBe("grace");
    expect(text()).not.toContain("Ada Example");
    expect(text()).toContain("Grace Example");
  });

  it("filters as you type and saves the search once typing stops, without reloading", async () => {
    await mount(board);
    const loads = vi.mocked(buildSubmissionView).mock.calls.length;
    vi.useFakeTimers();
    try {
      await type("grace");
      expect(text()).not.toContain("Ada Example");
      expect(new URLSearchParams(search).get("q")).toBeNull();
      await act(async () => vi.advanceTimersByTime(300));
    } finally {
      vi.useRealTimers();
    }
    await act(async () => {});
    expect(new URLSearchParams(search).get("q")).toBe("grace");
    expect(vi.mocked(buildSubmissionView).mock.calls.length).toBe(loads);
  });

  it("opens on the column filters in the URL", async () => {
    await mount(board, `${board.path}?f.status=Yes`);
    expect(text()).toContain("Ada Example");
    expect(text()).not.toContain("Grace Example");
  });
});

describe.each(BOARDS)("$name response table", (board) => {
  beforeEach(() => {
    vi.mocked(getSlotBinding).mockResolvedValue({ ...BINDING, gateAudience: "Members" } as never);
    vi.mocked(buildSubmissionView).mockResolvedValue({
      rows: [
        {
          ...row("ada", "Ada Example", ["d-design"], { "q:a": "Yes" }),
          detailFields: [
            { key: "q:a", label: "Coming back?", value: "Yes", source: "question", mapped: true },
            { key: "builtin:termsInLab", label: "Terms in lab", value: "2 terms", source: "builtin", mapped: false },
          ],
        },
      ],
      tableColumns: [{ key: "q:a", label: "Coming back?", hidden: false, source: "question", role: "display", questionKey: "a" }],
    } as never);
  });

  const memberButton = () =>
    Array.from(document.querySelectorAll<HTMLButtonElement>("tbody button")).find(
      (b) => b.textContent === "Ada Example",
    );

  const panel = () => document.querySelector("[data-side-panel-slot] [data-side-panel=response]");

  it("opens a member in the side panel and keeps it in the URL", async () => {
    await mount(board);
    await act(async () => memberButton()!.click());
    expect(new URLSearchParams(search).get("side")).toMatch(/^response:/);
    const drawer = panel()!;
    expect(drawer.textContent).toContain("Coming back?");
    expect(drawer.textContent).toContain("Terms in lab");
    expect(drawer.textContent).toContain("Not in the table");
  });

  it("opens the panel for the member in an old ?open= link", async () => {
    await mount(board, `${board.path}?open=ada`);
    expect(panel()?.textContent).toContain("Ada Example");
    expect(new URLSearchParams(search).get("open")).toBeNull();
  });

  const deleteButton = () =>
    Array.from(document.querySelectorAll("[data-side-panel-slot] button")).find((b) => b.textContent === "Delete response");

  it("gives viewers no Delete response", async () => {
    vi.mocked(canManageStaffing).mockResolvedValue(false);
    await mount(board, `${board.path}?open=ada`);
    expect(deleteButton()).toBeUndefined();
  });

  it("lets managers delete from the panel, and says who added a response", async () => {
    vi.mocked(buildSubmissionView).mockResolvedValue({
      rows: [{ ...row("ada", "Ada Example", ["d-design"]), submissionId: "s1", enteredBy: "Grace Example" }],
      tableColumns: [],
    } as never);
    await mount(board, `${board.path}?open=ada`);
    expect(deleteButton()).toBeTruthy();
    expect(panel()?.textContent).toContain("Added by Grace Example");
    const form = deleteButton()!.closest("form")!;
    expect(new FormData(form).get("intent")).toBe("delete-response");
    expect(new FormData(form).get("submissionId")).toBe("s1");
  });
});
