// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { click, getButton, renderDom } from "~/test-utils/render";
import { DEFAULT_FILTERS, type PartnerCardModel } from "../../lib/partner-board";
import type { RenewalCardModel } from "../../lib/partner-renewals";
import { PARTNER_STAGES } from "../../lib/partner-application";
import { PartnerBoard } from "../PartnerBoard";
import { RenewalsBoard } from "../RenewalsBoard";

const card = {
  id: "a1", title: "Sensor dashboard", stage: PARTNER_STAGES[0], status: PARTNER_STAGES[0], position: 0, contactName: "Ada", orgName: null,
  domains: [], targetTerms: [], nextStep: null, nextStepDueAt: null, feeCents: null, lastActivityAt: "2026-10-01T00:00:00Z", holdUntil: null,
  resultingProjectId: null, projectIconEmoji: null, meetingRequestedAt: null, pendingRequestCount: 0, meetingCount: 0, source: "Portal",
  hasUnreadEmail: false, createdAt: "2026-10-01T00:00:00Z",
} as unknown as PartnerCardModel;
const renewal: RenewalCardModel = {
  projectId: "p1", name: "Atlas", iconEmoji: null, orgName: null, termCount: 1, piUserId: null, piName: null, piPhotoUrl: null, column: "undecided",
  fromTermCode: null, nextStep: null, nextStepDueAt: null, lastContactAt: null, reason: null, feeCents: null, lastRoles: [],
  decidedRoles: [], maintenance: null,
};

function mount(node: React.ReactNode) {
  const Stub = createRoutesStub([{ path: "/", Component: () => <ToastProvider><DialogProvider>{node}</DialogProvider></ToastProvider> }]);
  return renderDom(<Stub />).container;
}

const partners = (query: string, clear = vi.fn()) =>
  mount(<PartnerBoard cards={[card]} canEdit={false} staleDays={14} currentTermStartIso={null} query={query} filters={DEFAULT_FILTERS} onClearFilters={clear} sort="manual" onOpen={() => {}} />);
const renewals = (query: string, clear = vi.fn()) =>
  mount(
    <RenewalsBoard cards={[renewal]} query={query} onClearSearch={clear} lastTermCode="26F" decisionTerm={{ id: "t", code: "27W" }} termOptions={[]}
      domains={[]} coreMembers={[]} pickedTermId="t" maintenancePrices={{} as never} />,
  );

describe.each([
  ["Partners", partners, "No applications match"],
  ["Renewals", renewals, "No projects match"],
] as const)("%s board", (_name, board, title) => {
  it("shows the no-results state with one way to clear", () => {
    const clear = vi.fn();
    const root = board("zzz", clear);
    expect(root.querySelector("[data-no-results]")!.textContent).toContain(title);
    click(getButton(root, "Clear filters"));
    expect(clear).toHaveBeenCalledOnce();
  });

  it("shows its columns when nothing is searched, and never calls their cards tasks", () => {
    const root = board("");
    expect(root.querySelector("[data-no-results]")).toBeNull();
    expect(root.textContent).not.toMatch(/tasks/i);
  });
});

it("treats a PI no project has as nothing matching", () => {
  const root = mount(
    <RenewalsBoard cards={[renewal]} query="" pis={["u9"]} onClearSearch={() => {}} lastTermCode="26F" decisionTerm={{ id: "t", code: "27W" }} termOptions={[]}
      domains={[]} coreMembers={[]} pickedTermId="t" maintenancePrices={{} as never} />,
  );
  expect(root.querySelector("[data-no-results]")!.textContent).toContain("No projects match");
});

describe("when only the Display options hide the cards", () => {
  const rejected = { ...card, stage: "Rejected", status: "Rejected", lastActivityAt: "2026-01-01T00:00:00Z" } as PartnerCardModel;
  const board = (filters = DEFAULT_FILTERS) =>
    mount(<PartnerBoard cards={[rejected]} canEdit={false} staleDays={14} currentTermStartIso="2026-09-01T00:00:00Z" query="" filters={filters} onClearFilters={() => {}} sort="manual" onOpen={() => {}} />);

  it("keeps the columns, since there is no filter to clear", () => {
    const root = board();
    expect(root.querySelector("[data-no-results]")).toBeNull();
    expect(root.textContent).toContain("Rejected");
  });

  it("offers to clear a column filter", () => {
    expect(board({ ...DEFAULT_FILTERS, sources: ["Form"] }).querySelector("[data-no-results]")).not.toBeNull();
  });
});
