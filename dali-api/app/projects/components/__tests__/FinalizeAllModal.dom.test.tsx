// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";

vi.mock("react-router", () => ({ useRevalidator: () => ({ revalidate: vi.fn(), state: "idle" }) }));
const confirm = vi.fn();
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));
vi.mock("~/components/Modal", () => ({
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ModalHeader: () => null,
}));
vi.mock("~/mentorship/components/PairingReviewPanel", () => ({ PairingReviewPanel: () => null }));
vi.mock("../PromoteMentorsNotice", () => ({ PromoteMentorsNotice: () => null, useNonP3Mentors: () => [] }));
import { renderDom, getButton } from "~/test-utils/render";
import { FinalizeAllModal } from "../FinalizeAllModal";

const fetchMock = vi.fn();

beforeEach(() => {
  confirm.mockReset();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({ projects: [] })));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

async function press() {
  const { container } = renderDom(
    <FinalizeAllModal
      open
      onClose={() => {}}
      cycleId="cyc-1"
      termId="term-1"
      projects={[
        { id: "p1", name: "Atlas" },
        { id: "p2", name: "Beacon" },
      ]}
    />,
  );
  await act(async () => getButton(container, "Finalize all (2 projects)").click());
}

describe("FinalizeAllModal", () => {
  it("asks first, naming the project count and the steps, and runs nothing when declined", async () => {
    confirm.mockResolvedValue(false);
    await press();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Finalize 2 projects?",
        description: expect.stringContaining("Propagate assignments"),
      }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("finalizes every project once confirmed", async () => {
    confirm.mockResolvedValue(true);
    await press();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      projectIds: ["p1", "p2"],
      automations: ["assignments"],
    });
  });
});
